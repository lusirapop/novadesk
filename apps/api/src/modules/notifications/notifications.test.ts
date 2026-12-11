import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../app'
import type { Db } from '../../db/client'
import { createTestDb, seedBasic, TEST_NOW } from '../../db/test-utils'

let db: Db
const app = () => createApp({ db, now: () => TEST_NOW })
const patch = (path: string, body: string) =>
  app().request(path, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body
  })

type Rule = { id: string; kind: string; name: string; description: string; enabled: boolean }

beforeEach(async () => {
  db = createTestDb()
  await seedBasic(db)
})

describe('GET /api/notification-rules', () => {
  it('คืนกฎทั้ง 4 ข้อตาม Mockup พร้อมสถานะเปิดปิด', async () => {
    const res = await app().request('/api/notification-rules')

    expect(res.status).toBe(200)
    const body = (await res.json()) as { items: Rule[] }
    expect(body.items.map((r) => [r.id, r.enabled])).toEqual([
      ['rule-risk', true],
      ['rule-eta-late', true],
      ['rule-breach', true],
      ['rule-p1-unassigned', false]
    ])
  })
})

describe('PATCH /api/notification-rules/:id', () => {
  it('ปิดกฎได้และคืนกฎที่อัปเดตแล้ว', async () => {
    const res = await patch('/api/notification-rules/rule-risk', '{"enabled":false}')

    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ id: 'rule-risk', enabled: false })
    const list = (await (await app().request('/api/notification-rules')).json()) as {
      items: Rule[]
    }
    expect(list.items.find((r) => r.id === 'rule-risk')?.enabled).toBe(false)
  })

  it('enabled ไม่ใช่ boolean ตอบ 400', async () => {
    const res = await patch('/api/notification-rules/rule-risk', '{"enabled":"no"}')

    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } })
  })

  it('JSON ไม่ถูกต้องตอบ 400', async () => {
    const res = await patch('/api/notification-rules/rule-risk', '{enabled')

    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: { code: 'INVALID_JSON' } })
  })

  it('ไม่พบกฎตอบ 404', async () => {
    const res = await patch('/api/notification-rules/rule-unknown', '{"enabled":true}')

    expect(res.status).toBe(404)
    expect(await res.json()).toMatchObject({ error: { code: 'RULE_NOT_FOUND' } })
  })
})

describe('GET /api/notifications', () => {
  it('คืนการแจ้งเตือนล่าสุดและจำนวนที่ยังไม่อ่าน', async () => {
    await app().request('/api/sla/check', { method: 'POST' })

    const res = await app().request('/api/notifications')
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      unread: number
      items: { ticketCode: string; message: string; state: string }[]
    }
    expect(body.unread).toBe(3)
    expect(body.items.map((n) => n.ticketCode).sort()).toEqual(['ND-2038', 'ND-2040', 'ND-2042'])
    expect(body.items.find((n) => n.ticketCode === 'ND-2038')?.message).toBe(
      'ND-2038 ถึงหน้างาน เกิน 10 นาที'
    )
  })
})
