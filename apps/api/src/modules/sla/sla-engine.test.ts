import { describe, expect, it } from 'vitest'
import { computeSla, type SlaInput, type SlaPause, type SlaResult } from './sla-engine'

// กรณีทดสอบตาม docs/plans/day3-sla-alerts.md ทุกเวลาเป็นเวลาไทย (Asia/Bangkok, UTC+7 ไม่มี Daylight Saving)
// แปลงเป็น ISO UTC ด้วย offset +07:00 ที่ระบุชัด ผลจึงเหมือนกันทุกเครื่องและบน Runner ของ CI

const bkk = (local: string) => new Date(`${local.replace(' ', 'T')}:00+07:00`).toISOString()

// วันหยุดในช่วงที่ทดสอบ (ตรงกับ seed: วันพ่อ 5 ธ.ค. ตรงกับเสาร์ จึงชดเชยจันทร์ 7 ธ.ค.)
const HOLIDAYS = ['2026-12-05', '2026-12-07', '2026-12-10', '2026-12-31', '2027-01-01']

const input = (overrides: Partial<SlaInput> = {}): SlaInput => ({
  tier: 'standard',
  priority: 2,
  requiresOnsite: true,
  status: 'new',
  pausedReason: null,
  reportedAt: bkk('2026-12-15 10:00'),
  acknowledgedAt: null,
  onsiteAt: null,
  resolvedAt: null,
  pauses: [],
  holidays: HOLIDAYS,
  ...overrides
})

const pause = (from: string, to: string | null, reason = 'รอลูกค้า'): SlaPause => ({
  startedAt: bkk(from),
  endedAt: to ? bkk(to) : null,
  reason
})

const stepOf = (result: SlaResult, key: string) => {
  const step = result.steps.find((s) => s.key === key)
  if (!step) throw new Error(`ไม่มีขั้น ${key}`)
  return step
}

describe('computeSla: กำหนดเวลาของแต่ละขั้น (กรณี 1-21)', () => {
  it.each([
    [1, 'premium', 'ack', 2, '2026-12-12 10:00', [], '2026-12-12 10:15'],
    [2, 'premium', 'onsite', 2, '2026-12-12 23:00', [], '2026-12-13 01:00'],
    [3, 'premium', 'resolve', 2, '2026-12-10 20:00', [], '2026-12-11 02:00'],
    [4, 'standard', 'ack', 2, '2026-12-15 10:00', [], '2026-12-15 10:30'],
    [5, 'standard', 'ack', 2, '2026-12-11 16:30', [], '2026-12-11 17:00'],
    [6, 'standard', 'ack', 2, '2026-12-11 17:40', [], '2026-12-14 09:00'],
    [7, 'standard', 'onsite', 2, '2026-12-11 17:40', [], '2026-12-14 12:30'],
    [8, 'standard', 'ack', 2, '2026-12-15 08:29', [], '2026-12-15 09:00'],
    [9, 'standard', 'ack', 2, '2026-12-15 08:30', [], '2026-12-15 09:00'],
    [10, 'standard', 'ack', 2, '2026-12-15 17:29', [], '2026-12-16 08:59'],
    [11, 'standard', 'ack', 2, '2026-12-15 17:30', [], '2026-12-16 09:00'],
    [12, 'standard', 'resolve', 2, '2026-12-15 14:00', [], '2026-12-16 14:00'],
    [13, 'standard', 'onsite', 2, '2026-12-09 17:00', [], '2026-12-11 12:00'],
    [14, 'standard', 'ack', 2, '2026-12-07 10:00', [], '2026-12-08 09:00'],
    [15, 'basic', 'ack', 2, '2026-12-11 16:30', [], '2026-12-14 09:30'],
    [16, 'basic', 'onsite', 2, '2026-12-04 10:00', [], '2026-12-08 10:00'],
    [17, 'basic', 'resolve', 2, '2026-12-30 16:00', [], '2027-01-06 16:00'],
    [18, 'premium', 'resolve', 4, '2026-12-12 10:00', [], '2026-12-16 17:30'],
    [
      19,
      'standard',
      'onsite',
      2,
      '2026-12-15 09:00',
      [['2026-12-15 10:00', '2026-12-15 12:00']],
      '2026-12-15 15:00'
    ],
    [
      20,
      'standard',
      'ack',
      2,
      '2026-12-15 16:00',
      [['2026-12-15 16:10', '2026-12-16 09:00']],
      '2026-12-16 09:20'
    ],
    [
      21,
      'premium',
      'onsite',
      2,
      '2026-12-12 10:00',
      [['2026-12-12 10:30', '2026-12-12 11:30']],
      '2026-12-12 13:00'
    ]
  ] as const)(
    'กรณี %i: %s ขั้น %s P%i รับแจ้ง %s ครบกำหนด %s',
    (_case, tier, stage, priority, reported, pauses, expected) => {
      const result = computeSla(
        input({
          tier,
          priority,
          reportedAt: bkk(reported),
          pauses: pauses.map(([from, to]) => pause(from, to))
        }),
        bkk(reported)
      )
      expect(stepOf(result, stage).dueAt).toBe(bkk(expected))
    }
  )
})

describe('computeSla: ขั้นของ Ticket (กรณี 22-25)', () => {
  it('กรณี 22: P4 มี 3 ขั้นแม้ระบุว่าต้องไปหน้างาน และแก้ไขเสร็จภายใน 3 วันทำการ (R2)', () => {
    const result = computeSla(input({ priority: 4, requiresOnsite: true }), bkk('2026-12-15 10:00'))
    expect(result.steps.map((s) => s.key)).toEqual(['reported', 'ack', 'resolve'])
    // อ. 10:00-17:30 = 7.5 ชม., พ. และ พฤ. = 18 ชม., ศ. 18 ธ.ค. อีก 1.5 ชม.
    expect(stepOf(result, 'resolve').dueAt).toBe(bkk('2026-12-18 10:00'))
  })

  it('กรณี 23: Ticket ที่ไม่ต้องไปหน้างานมี 3 ขั้น ตอบรับแล้วขั้นถัดไปคือแก้ไขเสร็จ (R3)', () => {
    const result = computeSla(
      input({
        requiresOnsite: false,
        status: 'acknowledged',
        acknowledgedAt: bkk('2026-12-15 10:10')
      }),
      bkk('2026-12-15 11:00')
    )
    expect(result.steps.map((s) => s.key)).toEqual(['reported', 'ack', 'resolve'])
    expect(result.currentIndex).toBe(2)
    expect(result.next?.stage).toBe('resolve')
  })

  it('กรณี 24: ตอบรับช้ากว่ากำหนดถูกบันทึกว่าไม่ทัน และขั้นถึงหน้างานยังนับจากเวลารับแจ้ง', () => {
    const result = computeSla(
      input({
        reportedAt: bkk('2026-12-15 09:00'),
        status: 'acknowledged',
        acknowledgedAt: bkk('2026-12-15 10:00')
      }),
      bkk('2026-12-15 10:30')
    )
    expect(stepOf(result, 'reported')).toMatchObject({
      doneAt: bkk('2026-12-15 09:00'),
      dueAt: null
    })
    expect(stepOf(result, 'ack')).toMatchObject({
      dueAt: bkk('2026-12-15 09:30'),
      doneAt: bkk('2026-12-15 10:00'),
      metTarget: false
    })
    expect(stepOf(result, 'onsite')).toMatchObject({
      dueAt: bkk('2026-12-15 13:00'),
      doneAt: null,
      metTarget: null
    })
    expect(result.currentIndex).toBe(2)
  })

  it('กรณี 25: Ticket ที่แก้ไขแล้วไม่มีขั้นถัดไป', () => {
    const result = computeSla(
      input({
        status: 'resolved',
        acknowledgedAt: bkk('2026-12-15 10:05'),
        onsiteAt: bkk('2026-12-15 11:00'),
        resolvedAt: bkk('2026-12-15 14:00')
      }),
      bkk('2026-12-15 15:00')
    )
    expect(result.currentIndex).toBe(-1)
    expect(result.next).toBeNull()
    expect(result.steps.every((s) => s.doneAt !== null)).toBe(true)
  })
})

describe('computeSla: สถานะ SLA ขั้นถัดไป (กรณี 26-31)', () => {
  const premiumOnsite = input({
    tier: 'premium',
    reportedAt: bkk('2026-12-12 10:00'),
    status: 'acknowledged',
    acknowledgedAt: bkk('2026-12-12 10:05')
  })

  it('กรณี 26: เหลือ 31 นาทีจาก 120 (มากกว่า 25%) ยังปกติ', () => {
    const { next } = computeSla(premiumOnsite, bkk('2026-12-12 11:29'))
    expect(next).toMatchObject({
      stage: 'onsite',
      state: 'ok',
      remainingMinutes: 31,
      label: 'ถึงหน้างาน เหลือ 31 นาที',
      target: 'SLA 2 ชม.'
    })
  })

  it('กรณี 27: เหลือ 30 นาที = 25% พอดี เป็นใกล้เกิน (R4)', () => {
    const { next } = computeSla(premiumOnsite, bkk('2026-12-12 11:30'))
    expect(next).toMatchObject({ state: 'risk', remainingMinutes: 30, usedPercent: 75 })
  })

  it('กรณี 28: เหลือ 0 พอดีเป็นเกิน SLA (R4)', () => {
    const { next } = computeSla(premiumOnsite, bkk('2026-12-12 12:00'))
    expect(next).toMatchObject({
      state: 'breach',
      remainingMinutes: 0,
      usedPercent: 100,
      label: 'ถึงหน้างาน เกิน 0 นาที'
    })
  })

  it('กรณี 29: เกินมา 25 นาที', () => {
    const { next } = computeSla(premiumOnsite, bkk('2026-12-12 12:25'))
    expect(next).toMatchObject({
      state: 'breach',
      remainingMinutes: -25,
      label: 'ถึงหน้างาน เกิน 25 นาที'
    })
  })

  it('กรณี 30: Standard ไม่เสียเวลาในวันเสาร์ เหลือ 150 นาทีทำการ', () => {
    const { next } = computeSla(
      input({
        reportedAt: bkk('2026-12-11 16:00'),
        status: 'acknowledged',
        acknowledgedAt: bkk('2026-12-11 16:05')
      }),
      bkk('2026-12-12 12:00')
    )
    expect(next).toMatchObject({
      stage: 'onsite',
      state: 'ok',
      remainingMinutes: 150,
      label: 'ถึงหน้างาน เหลือ 2 ชม. 30 นาที ทำการ',
      target: 'SLA 4 ชม. ทำการ'
    })
  })

  it('กรณี 31: กำลังรอลูกค้า หยุดนับพร้อมเหตุผล และเวลาที่เหลือคงไว้ ณ ตอนเริ่มหยุด (R5)', () => {
    const { next } = computeSla(
      input({
        reportedAt: bkk('2026-12-15 09:00'),
        status: 'waiting_customer',
        pausedReason: 'รออนุมัติ Downtime',
        acknowledgedAt: bkk('2026-12-15 09:05'),
        pauses: [pause('2026-12-15 10:00', null, 'รออนุมัติ Downtime')]
      }),
      bkk('2026-12-15 16:00')
    )
    expect(next).toMatchObject({
      stage: 'onsite',
      state: 'paused',
      remainingMinutes: 180,
      label: 'หยุดนับ',
      target: 'รออนุมัติ Downtime'
    })
  })
})
