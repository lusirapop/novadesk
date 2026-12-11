import { describe, expect, it } from 'vitest'
import { formatRemaining, formatTarget } from './sla-format'

// กรณี 32-41 ใน docs/plans/day3-sla-alerts.md (กฎ R6)
// ไม่เกิน 2 หน่วย และใส่ "ทำการ" เฉพาะข้อความที่มีหน่วยชั่วโมงหรือวันของสัญญาที่นับเวลาทำการ

describe('formatRemaining (R6)', () => {
  it.each([
    [32, 6, false, 'เหลือ 6 นาที'],
    [33, 59, false, 'เหลือ 59 นาที'],
    [34, 60, false, 'เหลือ 1 ชม.'],
    [35, 75, false, 'เหลือ 1 ชม. 15 นาที'],
    [36, 120, true, 'เหลือ 2 ชม. ทำการ'],
    [37, 1080, true, 'เหลือ 2 วันทำการ'],
    [38, 600, true, 'เหลือ 1 วันทำการ 1 ชม.'],
    [39, -25, false, 'เกิน 25 นาที'],
    [40, -25, true, 'เกิน 25 นาที'],
    [41, 25, true, 'เหลือ 25 นาที']
  ])('กรณี %i: %i นาที (เวลาทำการ: %s) แสดง "%s"', (_case, minutes, businessTime, expected) => {
    expect(formatRemaining(minutes, businessTime)).toBe(expected)
  })

  it('เวลาทำการที่มีทั้งชั่วโมงและนาทีแสดง 2 หน่วยแล้วตามด้วย "ทำการ"', () => {
    expect(formatRemaining(150, true)).toBe('เหลือ 2 ชม. 30 นาที ทำการ')
  })

  it('เหลือศูนย์พอดีถือว่าเกิน', () => {
    expect(formatRemaining(0, false)).toBe('เกิน 0 นาที')
  })

  it('นับแบบนาฬิกาที่ยาวกว่า 1 วันแสดงวันและชั่วโมง ไม่เกิน 2 หน่วย', () => {
    expect(formatRemaining(24 * 60 + 2 * 60 + 5, false)).toBe('เหลือ 1 วัน 2 ชม.')
  })
})

describe('formatTarget', () => {
  it.each([
    ['premium', 'ack', 2, 'SLA 15 นาที'],
    ['premium', 'onsite', 2, 'SLA 2 ชม.'],
    ['premium', 'resolve', 2, 'SLA 6 ชม.'],
    ['standard', 'ack', 2, 'SLA 30 นาที'],
    ['standard', 'onsite', 2, 'SLA 4 ชม. ทำการ'],
    ['standard', 'resolve', 2, 'SLA 1 วันทำการ'],
    ['basic', 'ack', 2, 'SLA 2 ชม. ทำการ'],
    ['basic', 'onsite', 2, 'SLA 1 วันทำการ'],
    ['basic', 'resolve', 2, 'SLA 3 วันทำการ'],
    ['premium', 'resolve', 4, 'SLA 3 วันทำการ']
  ] as const)('%s ขั้น %s P%i แสดง "%s"', (tier, stage, priority, expected) => {
    expect(formatTarget(stage, tier, priority)).toBe(expected)
  })
})
