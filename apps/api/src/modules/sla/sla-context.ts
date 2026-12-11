import { inArray } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { holidays, slaPauses, type ContractTier, type Ticket } from '../../db/schema'
import { computeSla, type SlaInput, type SlaPause, type SlaResult } from './sla-engine'
import type { SlaStage } from './sla-rules'

// ส่วนที่แตะฐานข้อมูล: โหลดวันหยุดและช่วงหยุดนับ แล้วส่งเข้า SLA Engine (ฟังก์ชันล้วน)

export type SlaContext = {
  holidays: readonly string[]
  pausesByTicket: ReadonlyMap<number, SlaPause[]>
}

export const EMPTY_SLA_CONTEXT: SlaContext = { holidays: [], pausesByTicket: new Map() }

/** โหลดวันหยุดทั้งหมด และช่วงหยุดนับของ Ticket ที่ระบุ (ไม่ระบุ = ทุก Ticket) */
export const loadSlaContext = async (db: Db, ticketIds?: number[]): Promise<SlaContext> => {
  const holidayRows = await db.select({ date: holidays.date }).from(holidays)
  const pauseRows =
    ticketIds === undefined
      ? await db.select().from(slaPauses)
      : ticketIds.length === 0
        ? []
        : await db.select().from(slaPauses).where(inArray(slaPauses.ticketId, ticketIds))

  const pausesByTicket = new Map<number, SlaPause[]>()
  for (const row of pauseRows) {
    const list = pausesByTicket.get(row.ticketId) ?? []
    list.push({ startedAt: row.startedAt, endedAt: row.endedAt, reason: row.reason })
    pausesByTicket.set(row.ticketId, list)
  }
  return { holidays: holidayRows.map((h) => h.date), pausesByTicket }
}

/** ฟิลด์ของ Ticket ที่ Engine ใช้ (ฟิลด์ที่ไม่ระบุถือว่ายังไม่เกิด) */
export type SlaTicketFields = Pick<Ticket, 'status' | 'priority' | 'reportedAt'> &
  Partial<
    Pick<
      Ticket,
      'id' | 'requiresOnsite' | 'acknowledgedAt' | 'onsiteAt' | 'resolvedAt' | 'pausedReason'
    >
  >

export const toSlaInput = (
  ticket: SlaTicketFields,
  tier: ContractTier,
  context: SlaContext
): SlaInput => ({
  tier,
  priority: ticket.priority,
  requiresOnsite: Boolean(ticket.requiresOnsite),
  status: ticket.status,
  pausedReason: ticket.pausedReason ?? null,
  reportedAt: ticket.reportedAt,
  acknowledgedAt: ticket.acknowledgedAt ?? null,
  onsiteAt: ticket.onsiteAt ?? null,
  resolvedAt: ticket.resolvedAt ?? null,
  pauses: ticket.id === undefined ? [] : (context.pausesByTicket.get(ticket.id) ?? []),
  holidays: context.holidays
})

export const slaOf = (
  ticket: SlaTicketFields,
  tier: ContractTier,
  context: SlaContext,
  now: Date | string
): SlaResult =>
  computeSla(toSlaInput(ticket, tier, context), typeof now === 'string' ? now : now.toISOString())

/** สรุป SLA ขั้นถัดไปในรูปแบบเดียวกับที่หน้าเว็บใช้มาตั้งแต่ legacy/sla.ts */
export type SlaSummary = {
  stage: SlaStage | null
  stageName: string
  state: 'ok' | 'risk' | 'breach' | 'paused'
  remainingMinutes: number
  usedPercent: number
  label: string
  target: string
  dueAt: string | null
  businessTime: boolean
}

export const toSlaSummary = ({ next }: SlaResult): SlaSummary =>
  next
    ? {
        stage: next.stage,
        stageName: next.stageName,
        state: next.state,
        remainingMinutes: next.remainingMinutes,
        usedPercent: next.usedPercent,
        label: next.label,
        target: next.target,
        dueAt: next.dueAt,
        businessTime: next.businessTime
      }
    : {
        stage: null,
        stageName: '',
        state: 'ok',
        remainingMinutes: 0,
        usedPercent: 100,
        label: 'แก้ไขแล้ว',
        target: '',
        dueAt: null,
        businessTime: false
      }

/**
 * SLA ขั้นถัดไปแบบเดียวกับ calcSla เดิม (ใช้แทน legacy/sla.ts)
 * ไม่ส่ง context จะไม่มีวันหยุดและช่วงหยุดนับ ใช้ได้กับ Premium หรือเทสต์เท่านั้น
 */
export const calcSlaSummary = (
  ticket: SlaTicketFields,
  tier: ContractTier,
  now: Date | string = new Date(),
  context: SlaContext = EMPTY_SLA_CONTEXT
): SlaSummary => toSlaSummary(slaOf(ticket, tier, context, now))
