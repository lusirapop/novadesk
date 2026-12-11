import type { ContractTier } from '../../db/schema'
import { BUSINESS_DAY_MINUTES, isBusinessTime, stageTarget, type SlaStage } from './sla-rules'

// ข้อความเวลาตาม R6: ไม่เกิน 2 หน่วย และใส่ "ทำการ" เฉพาะข้อความที่มีหน่วยชั่วโมงหรือวัน
// ของขั้นที่นับเวลาทำการ (นาทีล้วนไม่ใส่ ตาม Mockup "ตอบรับ เหลือ 6 นาที" ของสัญญา Standard)

const HOUR = 60
const CLOCK_DAY = 24 * HOUR

const joinUnits = (first: string, second: string | null) => (second ? `${first} ${second}` : first)

/** ระยะเวลาแบบไม่มีเครื่องหมาย เช่น "1 ชม. 15 นาที", "2 ชม. ทำการ", "1 วันทำการ 1 ชม." */
export const formatDuration = (minutes: number, businessTime: boolean) => {
  const total = Math.abs(Math.round(minutes))
  const dayLength = businessTime ? BUSINESS_DAY_MINUTES : CLOCK_DAY
  const days = Math.floor(total / dayLength)
  const hours = Math.floor((total % dayLength) / HOUR)
  const mins = total % HOUR

  if (days > 0) {
    const dayText = businessTime ? `${days} วันทำการ` : `${days} วัน`
    const rest = hours > 0 ? `${hours} ชม.` : mins > 0 ? `${mins} นาที` : null
    return joinUnits(dayText, rest)
  }
  if (hours > 0) {
    const text = joinUnits(`${hours} ชม.`, mins > 0 ? `${mins} นาที` : null)
    return businessTime ? `${text} ทำการ` : text
  }
  return `${mins} นาที`
}

/** "เหลือ ..." เมื่อยังมีเวลา และ "เกิน ..." เมื่อเหลือศูนย์หรือติดลบ (R4, R6) */
export const formatRemaining = (minutes: number, businessTime: boolean) =>
  minutes > 0
    ? `เหลือ ${formatDuration(minutes, businessTime)}`
    : `เกิน ${formatDuration(minutes, businessTime)}`

/** ข้อความระยะ SLA ของขั้น เช่น "SLA 2 ชม.", "SLA 1 วันทำการ" */
export const formatTarget = (stage: SlaStage, tier: ContractTier, priority: number) =>
  `SLA ${formatDuration(stageTarget(stage, tier, priority), isBusinessTime(stage, tier, priority))}`
