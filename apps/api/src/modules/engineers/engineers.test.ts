import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../app'
import { createTestDb, seedBasic } from '../../db/test-utils'

describe('GET /api/engineers', () => {
  let app: ReturnType<typeof createApp>

  beforeEach(async () => {
    const db = createTestDb()
    await seedBasic(db)
    app = createApp({ db })
  })

  it('คืนช่างทุกทีมที่สถานะไม่ใช่ off', async () => {
    const res = await app.request('/api/engineers')

    expect(res.status).toBe(200)
    const body: { id: string; status: string }[] = await res.json()
    expect(body).toHaveLength(8)
    expect(body.every((e) => e.status !== 'off')).toBe(true)
    expect(body.map((e) => e.id)).not.toContain('eng-kittipong')
    expect(body.map((e) => e.id)).not.toContain('eng-narong')
  })

  it('กรองตามทีมเมื่อส่ง ?team=', async () => {
    const res = await app.request('/api/engineers?team=server')

    expect(res.status).toBe(200)
    const body: { id: string; team: string }[] = await res.json()
    expect(body.map((e) => e.id).sort()).toEqual(['eng-anan', 'eng-piyanuch'])
    expect(body.every((e) => e.team === 'server')).toBe(true)
  })

  it('ตอบ 400 เมื่อทีมไม่ถูกต้อง', async () => {
    const res = await app.request('/api/engineers?team=hardware')

    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error.code).toBe('VALIDATION_ERROR')
    expect(body.error.message).toContain('network, server หรือ onsite')
  })

  it('ตอบ 400 เมื่อส่ง team ว่าง', async () => {
    const res = await app.request('/api/engineers?team=')

    expect(res.status).toBe(400)
    expect((await res.json()).error.code).toBe('VALIDATION_ERROR')
  })
})

describe('GET /api/engineers/:id', () => {
  let app: ReturnType<typeof createApp>

  beforeEach(async () => {
    const db = createTestDb()
    await seedBasic(db)
    app = createApp({ db })
  })

  it('คืนข้อมูลช่างพร้อมหน้างานที่กำลังไป', async () => {
    const res = await app.request('/api/engineers/eng-wichai')

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.team).toBe('network')
    expect(body.status).toBe('en_route')
    expect(body.currentSite.id).toBe('site-vejthara-opd')
  })

  it('ตอบ 404 เมื่อไม่พบช่าง', async () => {
    const res = await app.request('/api/engineers/eng-unknown')

    expect(res.status).toBe(404)
  })
})
