import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../app'
import type { Db } from '../../db/client'
import { tickets } from '../../db/schema'
import { createTestDb, seedBasic, TEST_NOW } from '../../db/test-utils'

// SLA ขั้น "ถึงหน้างาน" นับจากช่างคนแรกที่ไปถึง ส่งช่างรอบที่สองต้องไม่เขียนทับ onsite_at เดิม
describe('PATCH /api/dispatches/:id กับ onsite_at เมื่อส่งช่างหลายรอบ', () => {
  let db: Db
  let app: ReturnType<typeof createApp>

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(TEST_NOW)
    db = createTestDb()
    await seedBasic(db)
    app = createApp({ db, now: () => new Date() })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const json = { 'Content-Type': 'application/json' }

  const dispatch = async (engineerId: string) => {
    const res = await app.request('/api/tickets/ND-2042/dispatches', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ engineerId })
    })
    expect(res.status).toBe(201)
    return ((await res.json()) as { id: number }).id
  }

  const moveTo = async (id: number, status: string) => {
    const res = await app.request(`/api/dispatches/${id}`, {
      method: 'PATCH',
      headers: json,
      body: JSON.stringify({ status })
    })
    expect(res.status).toBe(200)
  }

  const onsiteAt = async () => {
    const [row] = await db.select().from(tickets).where(eq(tickets.code, 'ND-2042'))
    return row?.onsiteAt
  }

  it('ช่างคนที่สองถึงหน้างานภายหลัง onsite_at ยังเป็นเวลาที่ช่างคนแรกถึง', async () => {
    const first = await dispatch('eng-sukanya')
    await moveTo(first, 'en_route')
    await moveTo(first, 'onsite')
    await moveTo(first, 'done')
    expect(await onsiteAt()).toBe(TEST_NOW.toISOString())

    vi.setSystemTime(new Date(TEST_NOW.getTime() + 90 * 60_000))
    const second = await dispatch('eng-pimchanok')
    await moveTo(second, 'en_route')
    await moveTo(second, 'onsite')

    expect(await onsiteAt()).toBe(TEST_NOW.toISOString())
  })
})
