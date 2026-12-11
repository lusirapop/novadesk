import type { ContractTier, Ticket } from '../../db/schema'

// ขั้น SLA ใต้หัวข้อหน้ารายละเอียด Ticket (design.md หัวข้อ 4 "ขั้น SLA")
// เป้าหมายนับแบบนาฬิกาธรรมดาเหมือน legacy/sla.ts เพื่อให้ตรงกับแผง SLA ขั้นถัดไป
// วันที่ 3 ของ Workshop จะแทนที่ด้วย SLA Engine ที่นับเวลาทำการ

export type SlaStepKey = 'reported' | 'ack' | 'onsite' | 'resolve'

export type SlaStep = {
  key: SlaStepKey
  name: string
  /** เป้าหมายของขั้นเป็นนาทีนับจากรับแจ้ง (ขั้นรับแจ้งไม่มี) */
  targetMinutes: number | null
  dueAt: string | null
  doneAt: string | null
  /** ทำได้ภายในเป้าหมายหรือไม่ (null ถ้ายังไม่เสร็จ) */
  metTarget: boolean | null
}

export type SlaStepTicket = Pick<
  Ticket,
  | 'priority'
  | 'status'
  | 'requiresOnsite'
  | 'reportedAt'
  | 'acknowledgedAt'
  | 'onsiteAt'
  | 'resolvedAt'
>

const DAY = 24 * 60

const TARGET_MINUTES: Record<ContractTier, Record<Exclude<SlaStepKey, 'reported'>, number>> = {
  premium: { ack: 15, onsite: 2 * 60, resolve: 6 * 60 },
  standard: { ack: 30, onsite: 4 * 60, resolve: DAY },
  basic: { ack: 2 * 60, onsite: DAY, resolve: 3 * DAY }
}

// คำขอบริการ (P4) ทุกสัญญา: แก้ไขเสร็จภายใน 3 วัน ไม่มีขั้นถึงหน้างาน
const SERVICE_REQUEST_RESOLVE = 3 * DAY

const STEP_NAMES: Record<SlaStepKey, string> = {
  reported: 'รับแจ้ง',
  ack: 'ตอบรับ',
  onsite: 'ถึงหน้างาน',
  resolve: 'แก้ไขเสร็จ'
}

const addMinutes = (iso: string, minutes: number) =>
  new Date(new Date(iso).getTime() + minutes * 60_000).toISOString()

/** ขั้น SLA ทั้งหมดของ Ticket พร้อมเวลาครบกำหนด เวลาที่ทำได้จริง และตำแหน่งขั้นปัจจุบัน (-1 เมื่อครบทุกขั้น) */
export const buildSlaSteps = (ticket: SlaStepTicket, tier: ContractTier) => {
  const isServiceRequest = ticket.priority === 4
  const targets = TARGET_MINUTES[tier]

  const step = (key: Exclude<SlaStepKey, 'reported'>, doneAt: string | null): SlaStep => {
    const targetMinutes =
      key === 'resolve' && isServiceRequest ? SERVICE_REQUEST_RESOLVE : targets[key]
    const dueAt = addMinutes(ticket.reportedAt, targetMinutes)
    return {
      key,
      name: STEP_NAMES[key],
      targetMinutes,
      dueAt,
      doneAt,
      metTarget: doneAt === null ? null : doneAt <= dueAt
    }
  }

  const steps: SlaStep[] = [
    {
      key: 'reported',
      name: STEP_NAMES.reported,
      targetMinutes: null,
      dueAt: null,
      doneAt: ticket.reportedAt,
      metTarget: true
    },
    step('ack', ticket.acknowledgedAt)
  ]
  if (ticket.requiresOnsite && !isServiceRequest) steps.push(step('onsite', ticket.onsiteAt))
  steps.push(step('resolve', ticket.status === 'resolved' ? ticket.resolvedAt : null))

  return { steps, currentIndex: steps.findIndex((s) => s.doneAt === null) }
}
