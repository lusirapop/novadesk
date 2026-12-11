import type { ContractTier, TicketStatus } from '../../db/schema'
import {
  addBusinessMinutes,
  businessMinutesBetween,
  toHolidaySet,
  type HolidaySet
} from './business-time'
import { formatRemaining, formatTarget } from './sla-format'
import {
  isBusinessTime,
  RISK_RATIO,
  STAGE_NAMES,
  stageTarget,
  stagesFor,
  type SlaStage
} from './sla-rules'

// SLA Engine: ฟังก์ชันล้วน ไม่แตะฐานข้อมูล และไม่อ่านนาฬิกาเอง ผู้เรียกส่ง now, วันหยุด และช่วงหยุดนับเข้ามา

const MINUTE_MS = 60_000

export type SlaState = 'ok' | 'risk' | 'breach' | 'paused'

/** ช่วงที่ Ticket อยู่ในสถานะ "รอลูกค้า" (endedAt = null คือกำลังหยุดอยู่) */
export type SlaPause = { startedAt: string; endedAt: string | null; reason: string }

export type SlaInput = {
  tier: ContractTier
  priority: number
  requiresOnsite: boolean
  status: TicketStatus
  pausedReason: string | null
  reportedAt: string
  acknowledgedAt: string | null
  onsiteAt: string | null
  resolvedAt: string | null
  pauses: readonly SlaPause[]
  /** วันหยุดตามปฏิทินไทย YYYY-MM-DD */
  holidays: Iterable<string>
}

export type SlaStepKey = 'reported' | SlaStage

export type SlaStep = {
  key: SlaStepKey
  name: string
  /** เป้าหมายของขั้นเป็นนาทีนับจากรับแจ้ง (ขั้นรับแจ้งไม่มี) */
  targetMinutes: number | null
  /** นับเฉพาะเวลาทำการหรือไม่ */
  businessTime: boolean
  /** null เมื่อเป็นขั้นรับแจ้ง หรือยังคำนวณไม่ได้เพราะกำลังหยุดนับ */
  dueAt: string | null
  doneAt: string | null
  /** ทำได้ภายในกำหนดหรือไม่ (null ถ้ายังไม่เสร็จ) */
  metTarget: boolean | null
  /** เสร็จช้ากว่ากำหนดกี่นาที (นาทีทำการสำหรับขั้นที่นับเวลาทำการ) 0 ถ้าทัน null ถ้ายังไม่เสร็จ */
  lateMinutes: number | null
}

export type SlaNext = {
  stage: SlaStage
  stageName: string
  state: SlaState
  /** นาทีที่เหลือ (นาทีทำการสำหรับขั้นที่นับเวลาทำการ) ติดลบเมื่อเกิน */
  remainingMinutes: number
  usedPercent: number
  label: string
  /** ระยะ SLA เช่น "SLA 2 ชม." หรือเหตุผลที่หยุดนับ */
  target: string
  dueAt: string | null
  businessTime: boolean
}

export type SlaResult = {
  steps: SlaStep[]
  /** ตำแหน่งขั้นปัจจุบันใน steps หรือ -1 เมื่อแก้ไขเสร็จแล้ว */
  currentIndex: number
  next: SlaNext | null
}

type Clock = {
  /** นาทีที่นับได้ในช่วง [from, to) */
  between: (fromMs: number, toMs: number) => number
  /** เวลาที่ครบ minutes นาทีที่นับได้จาก start */
  add: (startMs: number, minutes: number) => number
}

const clockFor = (businessTime: boolean, holidays: HolidaySet): Clock =>
  businessTime
    ? {
        between: (from, to) => businessMinutesBetween(from, to, holidays),
        add: (start, minutes) => addBusinessMinutes(start, minutes, holidays)
      }
    : {
        between: (from, to) => Math.max(0, to - from) / MINUTE_MS,
        add: (start, minutes) => start + minutes * MINUTE_MS
      }

type PauseRange = { start: number; end: number | null }

/** ช่วงหยุดนับเรียงตามเวลา รวมช่วงที่ซ้อนกันเป็นช่วงเดียว (ช่วงที่ยังไม่จบกินทุกช่วงหลังจากนั้น) */
const toRanges = (pauses: readonly SlaPause[], reportedMs: number): PauseRange[] => {
  const sorted = pauses
    .map((p) => ({
      start: Math.max(Date.parse(p.startedAt), reportedMs),
      end: p.endedAt === null ? null : Date.parse(p.endedAt)
    }))
    .filter((p) => p.end === null || p.end > p.start)
    .sort((a, b) => a.start - b.start)
  const merged: PauseRange[] = []
  for (const range of sorted) {
    const last = merged[merged.length - 1]
    if (last && (last.end === null || range.start <= last.end)) {
      last.end = last.end === null || range.end === null ? null : Math.max(last.end, range.end)
    } else {
      merged.push({ ...range })
    }
  }
  return merged
}

/** กำหนดเวลาที่เลื่อนออกไปตามช่วงหยุดนับ (R5) หรือ null ถ้าไปติดช่วงที่ยังไม่จบ */
const dueAfterPauses = (
  reportedMs: number,
  target: number,
  pauses: PauseRange[],
  clock: Clock
): number | null => {
  let cursor = reportedMs
  let remaining = target
  for (const pause of pauses) {
    if (pause.start > cursor) {
      const countable = clock.between(cursor, pause.start)
      if (remaining <= countable) return clock.add(cursor, remaining)
      remaining -= countable
    }
    if (pause.end === null) return null
    cursor = Math.max(cursor, pause.end)
  }
  return clock.add(cursor, remaining)
}

/** นาทีที่ใช้ไปจริงตั้งแต่รับแจ้งถึง now ไม่รวมช่วงหยุดนับ */
const usedMinutes = (reportedMs: number, nowMs: number, pauses: PauseRange[], clock: Clock) => {
  const paused = pauses.reduce((sum, p) => {
    const end = Math.min(p.end ?? nowMs, nowMs)
    return end > p.start ? sum + clock.between(p.start, end) : sum
  }, 0)
  return clock.between(reportedMs, nowMs) - paused
}

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString())

export const computeSla = (input: SlaInput, now: string): SlaResult => {
  const holidays = toHolidaySet(input.holidays)
  const reportedMs = Date.parse(input.reportedAt)
  const nowMs = Date.parse(now)
  const pauses = toRanges(input.pauses, reportedMs)
  const doneAtOf: Record<SlaStage, string | null> = {
    ack: input.acknowledgedAt,
    onsite: input.onsiteAt,
    resolve: input.resolvedAt
  }

  const stageSteps = stagesFor(input.priority, input.requiresOnsite).map((stage): SlaStep => {
    const businessTime = isBusinessTime(stage, input.tier, input.priority)
    const targetMinutes = stageTarget(stage, input.tier, input.priority)
    const clock = clockFor(businessTime, holidays)
    const dueMs = dueAfterPauses(reportedMs, targetMinutes, pauses, clock)
    const doneAt = doneAtOf[stage]
    const doneMs = doneAt === null ? null : Date.parse(doneAt)
    return {
      key: stage,
      name: STAGE_NAMES[stage],
      targetMinutes,
      businessTime,
      dueAt: iso(dueMs),
      doneAt,
      metTarget: doneMs === null ? null : dueMs === null || doneMs <= dueMs,
      lateMinutes:
        doneMs === null ? null : dueMs === null ? 0 : Math.round(clock.between(dueMs, doneMs))
    }
  })

  const steps: SlaStep[] = [
    {
      key: 'reported',
      name: STAGE_NAMES.reported,
      targetMinutes: null,
      businessTime: false,
      dueAt: null,
      doneAt: input.reportedAt,
      metTarget: true,
      lateMinutes: 0
    },
    ...stageSteps
  ]

  const currentIndex =
    input.status === 'resolved' ? -1 : steps.findIndex((step) => step.doneAt === null)
  const current = steps[currentIndex]
  if (currentIndex === -1 || !current) return { steps, currentIndex: -1, next: null }

  const stage = current.key as SlaStage
  const target = current.targetMinutes ?? 0
  const clock = clockFor(current.businessTime, holidays)
  const remaining = Math.round(target - usedMinutes(reportedMs, nowMs, pauses, clock))
  const usedPercent = Math.min(100, Math.max(0, Math.round(((target - remaining) / target) * 100)))
  const stageName = STAGE_NAMES[stage]

  if (input.status === 'waiting_customer') {
    const openPause = input.pauses.find((p) => p.endedAt === null)
    return {
      steps,
      currentIndex,
      next: {
        stage,
        stageName,
        state: 'paused',
        remainingMinutes: remaining,
        usedPercent,
        label: 'หยุดนับ',
        target: input.pausedReason ?? openPause?.reason ?? 'รอลูกค้า',
        dueAt: current.dueAt,
        businessTime: current.businessTime
      }
    }
  }

  const state: SlaState =
    remaining <= 0 ? 'breach' : remaining <= target * RISK_RATIO ? 'risk' : 'ok'

  return {
    steps,
    currentIndex,
    next: {
      stage,
      stageName,
      state,
      remainingMinutes: remaining,
      usedPercent,
      label: `${stageName} ${formatRemaining(remaining, current.businessTime)}`,
      target: formatTarget(stage, input.tier, input.priority),
      dueAt: current.dueAt,
      businessTime: current.businessTime
    }
  }
}
