import { describe, expect, it } from 'vitest'
import { sortByNextSla } from '../tickets/ticket-sort'
import { computeSla, type SlaInput } from './sla-engine'

// กรณีขอบที่พบจาก /code-review ของ feature/sla-alerts (เวลาไทย UTC+7)
const bkk = (local: string) => new Date(`${local.replace(' ', 'T')}:00+07:00`).toISOString()

const input = (overrides: Partial<SlaInput> = {}): SlaInput => ({
  tier: 'standard',
  priority: 2,
  requiresOnsite: true,
  status: 'acknowledged',
  pausedReason: null,
  reportedAt: bkk('2026-12-15 09:00'),
  acknowledgedAt: bkk('2026-12-15 09:05'),
  onsiteAt: null,
  resolvedAt: null,
  pauses: [],
  holidays: [],
  ...overrides
})

describe('computeSla: ช่วงหยุดนับที่ซ้อนกัน', () => {
  it('นับช่วงที่ซ้อนกันครั้งเดียว ทั้งกำหนดเวลาและเวลาที่เหลือ', () => {
    const result = computeSla(
      input({
        pauses: [
          { startedAt: bkk('2026-12-15 10:00'), endedAt: bkk('2026-12-15 12:00'), reason: 'ก' },
          { startedAt: bkk('2026-12-15 11:00'), endedAt: bkk('2026-12-15 13:00'), reason: 'ข' }
        ]
      }),
      bkk('2026-12-15 14:00')
    )
    // หยุดจริง 10:00-13:00 = 3 ชม. ใช้ไป 09:00-10:00 และ 13:00-14:00 = 2 ชม. จาก 4 ชม.
    expect(result.next).toMatchObject({ stage: 'onsite', remainingMinutes: 120 })
    expect(result.steps.find((s) => s.key === 'onsite')?.dueAt).toBe(bkk('2026-12-15 16:00'))
  })
})

describe('computeSla: เวลาที่เกินของขั้นที่ผ่านแล้ว', () => {
  it('Standard ตอบรับช้าข้ามคืน นับเกินเป็นนาทีทำการ', () => {
    const result = computeSla(
      input({
        reportedAt: bkk('2026-12-15 16:50'),
        acknowledgedAt: bkk('2026-12-16 09:00')
      }),
      bkk('2026-12-16 09:10')
    )
    // ครบกำหนดตอบรับ 17:20 ตอบรับ 09:00 วันถัดไป = เกิน 10 นาที (17:20-17:30) + 30 นาที (08:30-09:00)
    expect(result.steps.find((s) => s.key === 'ack')).toMatchObject({
      metTarget: false,
      lateMinutes: 40
    })
  })

  it('ขั้นที่ทันกำหนดมี lateMinutes เป็น 0 และขั้นที่ยังไม่เสร็จเป็น null', () => {
    const result = computeSla(input(), bkk('2026-12-15 10:00'))
    expect(result.steps.find((s) => s.key === 'ack')?.lateMinutes).toBe(0)
    expect(result.steps.find((s) => s.key === 'onsite')?.lateMinutes).toBeNull()
  })
})

describe('sortByNextSla: เรียงตามเวลาครบกำหนดจริง', () => {
  it('Premium ที่ครบกำหนดใน 15 นาทีมาก่อน Standard ที่เหลือ 10 นาทีทำการแต่ครบกำหนดพรุ่งนี้', () => {
    const sorted = sortByNextSla([
      {
        code: 'ND-1',
        sla: { state: 'risk', remainingMinutes: 10, dueAt: bkk('2026-12-16 08:40') }
      },
      {
        code: 'ND-2',
        sla: { state: 'risk', remainingMinutes: 15, dueAt: bkk('2026-12-15 17:35') }
      }
    ])
    expect(sorted.map((r) => r.code)).toEqual(['ND-2', 'ND-1'])
  })
})
