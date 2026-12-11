import { describe, expect, it } from 'vitest'
import { createApp } from '../../app'
import { createTestDb, seedBasic, TEST_NOW } from '../../db/test-utils'
import { buildSlaSteps, type SlaStepTicket } from './sla-steps'

const REPORTED = '2026-12-03T05:45:00.000Z' // 12:45 น. เวลาประเทศไทย
const after = (minutes: number) =>
  new Date(new Date(REPORTED).getTime() + minutes * 60_000).toISOString()

const ticket = (overrides: Partial<SlaStepTicket> = {}): SlaStepTicket => ({
  priority: 2,
  status: 'acknowledged',
  requiresOnsite: true,
  reportedAt: REPORTED,
  acknowledgedAt: after(7),
  onsiteAt: null,
  resolvedAt: null,
  ...overrides
})

describe('buildSlaSteps', () => {
  it('Ticket ต้องไปหน้างานมี 4 ขั้นตามลำดับ รับแจ้ง ตอบรับ ถึงหน้างาน แก้ไขเสร็จ', () => {
    const { steps } = buildSlaSteps(ticket(), 'premium')
    expect(steps.map((s) => s.key)).toEqual(['reported', 'ack', 'onsite', 'resolve'])
    expect(steps.map((s) => s.name)).toEqual(['รับแจ้ง', 'ตอบรับ', 'ถึงหน้างาน', 'แก้ไขเสร็จ'])
  })

  it('Premium (ตัวอย่าง ND-2042): ตอบรับใน 7 นาที ขั้นปัจจุบันคือถึงหน้างาน ครบกำหนด +2 ชม. และแก้ไขเสร็จ +6 ชม.', () => {
    const { steps, currentIndex } = buildSlaSteps(ticket(), 'premium')
    expect(currentIndex).toBe(2)
    expect(steps[0]).toMatchObject({ doneAt: REPORTED, dueAt: null, metTarget: true })
    expect(steps[1]).toMatchObject({
      targetMinutes: 15,
      dueAt: after(15),
      doneAt: after(7),
      metTarget: true
    })
    expect(steps[2]).toMatchObject({
      targetMinutes: 120,
      dueAt: after(120),
      doneAt: null,
      metTarget: null
    })
    expect(steps[3]).toMatchObject({ targetMinutes: 360, dueAt: after(360), doneAt: null })
  })

  it('Standard ใช้เป้าหมาย ตอบรับ 30 นาที ถึงหน้างาน 4 ชม. แก้ไขเสร็จ 1 วัน', () => {
    const { steps } = buildSlaSteps(ticket(), 'standard')
    expect(steps.slice(1).map((s) => s.targetMinutes)).toEqual([30, 240, 1440])
  })

  it('Basic ใช้เป้าหมาย ตอบรับ 2 ชม. ถึงหน้างาน 1 วัน แก้ไขเสร็จ 3 วัน', () => {
    const { steps } = buildSlaSteps(ticket(), 'basic')
    expect(steps.slice(1).map((s) => s.targetMinutes)).toEqual([120, 1440, 4320])
  })

  it('ตอบรับช้ากว่าเป้าหมาย metTarget เป็น false', () => {
    const { steps } = buildSlaSteps(ticket({ acknowledgedAt: after(20) }), 'premium')
    expect(steps[1]?.metTarget).toBe(false)
  })

  it('ยังไม่ตอบรับ ขั้นปัจจุบันคือตอบรับ', () => {
    const { currentIndex } = buildSlaSteps(
      ticket({ status: 'new', acknowledgedAt: null }),
      'premium'
    )
    expect(currentIndex).toBe(1)
  })

  it('ช่างถึงหน้างานแล้ว ขั้นปัจจุบันคือแก้ไขเสร็จ', () => {
    const { steps, currentIndex } = buildSlaSteps(ticket({ onsiteAt: after(100) }), 'premium')
    expect(currentIndex).toBe(3)
    expect(steps[2]).toMatchObject({ doneAt: after(100), metTarget: true })
  })

  it('Ticket ที่ไม่ต้องไปหน้างานมี 3 ขั้น (ไม่มีถึงหน้างาน)', () => {
    const { steps, currentIndex } = buildSlaSteps(ticket({ requiresOnsite: false }), 'premium')
    expect(steps.map((s) => s.key)).toEqual(['reported', 'ack', 'resolve'])
    expect(currentIndex).toBe(2)
  })

  it('คำขอบริการ P4 ไม่มีขั้นถึงหน้างาน และแก้ไขเสร็จภายใน 3 วันทุกสัญญา', () => {
    const { steps } = buildSlaSteps(ticket({ priority: 4 }), 'premium')
    expect(steps.map((s) => s.key)).toEqual(['reported', 'ack', 'resolve'])
    expect(steps[2]?.targetMinutes).toBe(4320)
  })

  it('Ticket ที่แก้ไขแล้ว ทุกขั้นเสร็จ และ currentIndex เป็น -1', () => {
    const { steps, currentIndex } = buildSlaSteps(
      ticket({ status: 'resolved', onsiteAt: after(90), resolvedAt: after(200) }),
      'premium'
    )
    expect(currentIndex).toBe(-1)
    expect(steps.every((s) => s.doneAt !== null)).toBe(true)
  })
})

describe('GET /api/tickets/:code มี slaSteps', () => {
  it('ND-2042 คืน 4 ขั้น และขั้นปัจจุบันคือถึงหน้างาน', async () => {
    const db = createTestDb()
    await seedBasic(db)
    const app = createApp({ db, now: () => TEST_NOW })

    const res = await app.request('/api/tickets/ND-2042')
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      slaSteps: { steps: { key: string }[]; currentIndex: number }
    }
    expect(body.slaSteps.steps.map((s) => s.key)).toEqual(['reported', 'ack', 'onsite', 'resolve'])
    expect(body.slaSteps.currentIndex).toBe(2)
  })
})
