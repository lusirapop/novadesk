import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../app'
import type { Db } from '../../db/client'
import { notificationRules, notifications, slaPauses, tickets } from '../../db/schema'
import { createTestDb, seedBasic, TEST_NOW } from '../../db/test-utils'

// seedBasic ณ TEST_NOW (พฤ. 3 ธ.ค. 2569 14:00 น. เวลาไทย วันทำการ)
// - ND-2038 Premium ถึงหน้างาน เกิน 10 นาที (breach) มีช่างแล้ว
// - ND-2040 Standard P1 ตอบรับ เหลือ 6 นาทีจาก 30 (risk) ยังไม่มีช่าง
// - ND-2042 Premium ถึงหน้างาน เหลือ 25 นาทีจาก 120 (risk) ยังไม่มีช่าง
// - ND-2044 Premium P4 แก้ไขเสร็จ เหลือ 2 วันทำการ (ok)
// - ND-2027 Standard รอลูกค้า (paused)
// - ND-2001 Premium ปิดแล้วเมื่อ 2 วันก่อน ผ่านทุกขั้น

let db: Db
const minutesLater = (minutes: number) => new Date(TEST_NOW.getTime() + minutes * 60_000)
const appAt = (now: Date) => createApp({ db, now: () => now })
const get = (path: string, now = TEST_NOW) => appAt(now).request(path)
const post = (path: string, now = TEST_NOW) => appAt(now).request(path, { method: 'POST' })

type AttentionBody = { items: { code: string; sla: { state: string; remainingMinutes: number } }[] }

beforeEach(async () => {
  db = createTestDb()
  await seedBasic(db)
})

describe('GET /api/sla/summary', () => {
  it('สรุป 4 ช่องและเกิน SLA แยกตามลูกค้า 30 วัน', async () => {
    const res = await get('/api/sla/summary')

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      compliance30d: { percent: 100, met: 1, total: 1, target: 95 },
      breachNow: { count: 1, longestMinutes: 10 },
      breachWithinHour: { count: 2, unassigned: 2 },
      paused: { count: 1, longestMinutes: 0 },
      breachByCustomer30d: [{ customerId: 'cus-vejthara', name: 'รพ.เวชธารา', count: 1 }]
    })
  })

  it('หยุดนับนานที่สุดนับจากเวลาเริ่มรอลูกค้า', async () => {
    const [nd2027] = await db.select().from(tickets).where(eq(tickets.code, 'ND-2027'))
    await db.insert(slaPauses).values({
      ticketId: nd2027!.id,
      startedAt: new Date(TEST_NOW.getTime() - 3 * 1440 * 60_000).toISOString(),
      endedAt: null,
      reason: 'รออนุมัติ Downtime'
    })

    const body = (await (await get('/api/sla/summary')).json()) as {
      paused: { count: number; longestMinutes: number }
    }
    expect(body.paused).toEqual({ count: 1, longestMinutes: 3 * 1440 })
  })

  it('กรองตามระดับสัญญา', async () => {
    const body = (await (await get('/api/sla/summary?tier=standard')).json()) as {
      breachNow: { count: number }
      breachWithinHour: { count: number }
      paused: { count: number }
    }
    expect(body.breachNow.count).toBe(0)
    expect(body.breachWithinHour.count).toBe(1)
    expect(body.paused.count).toBe(1)
  })

  it('ระดับสัญญาไม่ถูกต้องตอบ 400', async () => {
    const res = await get('/api/sla/summary?tier=gold')

    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } })
  })
})

describe('GET /api/sla/attention', () => {
  it('Ticket ที่เกินและใกล้เกิน เรียงตามเวลาที่เหลือ น้อยไปมาก', async () => {
    const body = (await (await get('/api/sla/attention')).json()) as AttentionBody

    expect(body.items.map((t) => [t.code, t.sla.state, t.sla.remainingMinutes])).toEqual([
      ['ND-2038', 'breach', -10],
      ['ND-2040', 'risk', 6],
      ['ND-2042', 'risk', 25]
    ])
  })
})

describe('POST /api/sla/check', () => {
  it('สร้างการแจ้งเตือนตามกฎที่เปิดอยู่', async () => {
    const res = await post('/api/sla/check')

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ checked: 5, created: 3 })
    const rows = await db.select().from(notifications)
    expect(rows.map((n) => [n.ruleId, n.stage, n.state]).sort()).toEqual([
      ['rule-breach', 'onsite', 'breach'],
      ['rule-risk', 'ack', 'risk'],
      ['rule-risk', 'onsite', 'risk']
    ])
  })

  it('เรียกซ้ำโดยสถานะไม่เปลี่ยน ไม่สร้างการแจ้งเตือนซ้ำ', async () => {
    await post('/api/sla/check')
    const res = await post('/api/sla/check')

    expect(await res.json()).toEqual({ checked: 5, created: 0 })
    expect(await db.select().from(notifications)).toHaveLength(3)
  })

  it('สถานะเปลี่ยนจากใกล้เกินเป็นเกิน แจ้งใหม่ 1 ครั้งต่อขั้น', async () => {
    await post('/api/sla/check')
    // 30 นาทีต่อมา ND-2040 ตอบรับเกิน และ ND-2042 ถึงหน้างานเกิน
    const res = await post('/api/sla/check', minutesLater(30))

    expect(await res.json()).toEqual({ checked: 5, created: 2 })
  })

  it('กฎที่ปิดอยู่ไม่สร้างการแจ้งเตือน', async () => {
    await db
      .update(notificationRules)
      .set({ enabled: false })
      .where(eq(notificationRules.id, 'rule-risk'))

    expect(await (await post('/api/sla/check')).json()).toEqual({ checked: 5, created: 1 })
  })

  it('P1 ของสัญญา Premium ที่ยังไม่มีช่างเกิน 10 นาที แจ้งเมื่อเปิดกฎ', async () => {
    await db
      .update(notificationRules)
      .set({ enabled: true })
      .where(eq(notificationRules.id, 'rule-p1-unassigned'))
    await db.update(tickets).set({ priority: 1 }).where(eq(tickets.code, 'ND-2042'))

    await post('/api/sla/check')
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.ruleId, 'rule-p1-unassigned'))
    expect(rows).toHaveLength(1)
  })
})
