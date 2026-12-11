import type { ContractTier } from '../../db/schema'

// กติกา SLA ตามระดับสัญญา (design.md หัวข้อ 5) เป็นแหล่งเดียวของค่าเป้าหมายทั้งระบบ

export type SlaStage = 'ack' | 'onsite' | 'resolve'

/** 1 วันทำการ = 9 ชั่วโมงทำการ (08:30-17:30) */
export const BUSINESS_DAY_MINUTES = 9 * 60

/** ใกล้เกินเมื่อเวลาที่เหลือ ≤ 25% ของ SLA ขั้นนั้น (R4) */
export const RISK_RATIO = 0.25

/** เป้าหมายเป็นนาที นับจากเวลารับแจ้ง (Standard และ Basic เป็นนาทีทำการ) */
export const STAGE_TARGETS: Record<ContractTier, Record<SlaStage, number>> = {
  premium: { ack: 15, onsite: 2 * 60, resolve: 6 * 60 },
  standard: { ack: 30, onsite: 4 * 60, resolve: BUSINESS_DAY_MINUTES },
  basic: { ack: 2 * 60, onsite: BUSINESS_DAY_MINUTES, resolve: 3 * BUSINESS_DAY_MINUTES }
}

/** คำขอบริการ (P4) ทุกสัญญา: แก้ไขเสร็จภายใน 3 วันทำการ ไม่มีขั้นถึงหน้างาน (R2) */
export const SERVICE_REQUEST_PRIORITY = 4
export const SERVICE_REQUEST_RESOLVE = 3 * BUSINESS_DAY_MINUTES

export const STAGE_NAMES: Record<SlaStage | 'reported', string> = {
  reported: 'รับแจ้ง',
  ack: 'ตอบรับ',
  onsite: 'ถึงหน้างาน',
  resolve: 'แก้ไขเสร็จ'
}

const isServiceRequest = (priority: number) => priority === SERVICE_REQUEST_PRIORITY

/** เป้าหมายของขั้น (นาที) */
export const stageTarget = (stage: SlaStage, tier: ContractTier, priority: number) =>
  stage === 'resolve' && isServiceRequest(priority)
    ? SERVICE_REQUEST_RESOLVE
    : STAGE_TARGETS[tier][stage]

/** ขั้นนี้นับเฉพาะเวลาทำการหรือไม่ (Premium นับ 24 ชม. ยกเว้นขั้นแก้ไขเสร็จของ P4) */
export const isBusinessTime = (stage: SlaStage, tier: ContractTier, priority: number) =>
  tier !== 'premium' || (stage === 'resolve' && isServiceRequest(priority))

/** ขั้นที่ Ticket ต้องผ่าน ไม่รวมขั้นรับแจ้ง (R2, R3) */
export const stagesFor = (priority: number, requiresOnsite: boolean): SlaStage[] =>
  requiresOnsite && !isServiceRequest(priority) ? ['ack', 'onsite', 'resolve'] : ['ack', 'resolve']
