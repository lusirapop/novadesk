import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../app'
import type { Db } from '../../db/client'
import { createTestDb, seedBasic, TEST_NOW } from '../../db/test-utils'
import { tickets, ticketEvents } from '../../db/schema'
import { nextTicketCode } from './ticket-code'
import { createTicket } from './ticket-service'

describe('Tickets API', () => {
  let db: Db
  let app: ReturnType<typeof createApp>

  beforeEach(async () => {
    db = createTestDb()
    await seedBasic(db)
    app = createApp({ db, now: () => TEST_NOW })
  })

  describe('GET /api/tickets', () => {
    it('คืนเฉพาะ Ticket ที่ยังไม่ปิด เรียงตามเวลาที่เหลือของ SLA ขั้นถัดไป หยุดนับอยู่ท้ายสุด', async () => {
      const res = await app.request('/api/tickets')

      expect(res.status).toBe(200)
      const body = await res.json()
      const items = body.items as {
        code: string
        sla: { state: string; remainingMinutes: number }
      }[]
      expect(items.map((t) => t.code).sort()).toEqual([
        'ND-2027',
        'ND-2038',
        'ND-2040',
        'ND-2042',
        'ND-2044'
      ])
      expect(body.total).toBe(5)
      expect(items.at(-1)?.code).toBe('ND-2027')
      const active = items
        .filter((t) => t.sla.state !== 'paused')
        .map((t) => t.sla.remainingMinutes)
      expect(active).toEqual([...active].sort((a, b) => a - b))
    })

    it('แต่ละรายการมีลูกค้า สัญญา และ SLA ขั้นถัดไป', async () => {
      const res = await app.request('/api/tickets')
      const body = await res.json()
      const nd2042 = body.items.find((t: { code: string }) => t.code === 'ND-2042')

      expect(nd2042.customer.name).toBe('รพ.เวชธารา')
      expect(nd2042.contract.tier).toBe('premium')
      expect(nd2042.statusLabel).toBe('ตอบรับแล้ว')
      expect(nd2042.sla.label).toBe('ถึงหน้างาน เหลือ 25 นาที')
      expect(nd2042.sla.state).toBe('risk')
    })
  })

  describe('GET /api/tickets/:code', () => {
    it('คืนรายละเอียด Ticket พร้อมหน้างานและประวัติ', async () => {
      const res = await app.request('/api/tickets/ND-2038')

      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.site.name).toBe('อาคารอำนวยการ')
      expect(body.engineer.name).toBe('วิชัย สายทอง')
      expect(body.events[0].body).toBe('รับแจ้งเหตุ ND-2038')
    })

    it('ตอบ 404 เมื่อไม่พบ Ticket', async () => {
      const res = await app.request('/api/tickets/ND-9999')

      expect(res.status).toBe(404)
      const body = await res.json()
      expect(body.error.message).toBe('ไม่พบ Ticket ND-9999 ตรวจเลข Ticket อีกครั้ง')
    })

    it('ตอบ 400 เมื่อเลข Ticket ผิดรูปแบบ', async () => {
      const res = await app.request('/api/tickets/2042')

      expect(res.status).toBe(400)
      const body = await res.json()
      expect(body.error.code).toBe('VALIDATION_ERROR')
    })
  })
})

describe('createTicket', () => {
  it('สร้าง Ticket ใหม่ต่อจากเลขล่าสุด สถานะเริ่มต้นเป็น new', async () => {
    const db = createTestDb()
    await seedBasic(db)

    const ticket = await createTicket(
      db,
      {
        customerId: 'cus-vejthara',
        contractId: 'ma-2569-014',
        title: 'เครื่องพิมพ์ห้องจ่ายยาไม่พิมพ์',
        priority: 3,
        channel: 'phone',
        requiresOnsite: false
      },
      TEST_NOW
    )

    expect(ticket.code).toBe('ND-2045')
    expect(ticket.status).toBe('new')
    expect(ticket.reportedAt).toBe(TEST_NOW.toISOString())
    expect(ticket.contract.tier).toBe('premium')
  })
})

describe('nextTicketCode', () => {
  it('ใช้เลข ND-1 เมื่อยังไม่มี Ticket', async () => {
    expect(await nextTicketCode(createTestDb())).toBe('ND-1')
  })

  it('ต่อจากเลขล่าสุด', async () => {
    const db = createTestDb()
    await seedBasic(db)

    expect(await nextTicketCode(db)).toBe('ND-2045')
  })

  it('เทียบเลขเป็นตัวเลข ไม่ใช่ข้อความ (ND-999 < ND-2044)', async () => {
    const db = createTestDb()
    await seedBasic(db)
    await insertRawTicket(db, 'ND-999')

    expect(await nextTicketCode(db)).toBe('ND-2045')
  })

  it('ND-9 กับ ND-10 ได้ ND-11', async () => {
    const db = createTestDb()
    await seedBasic(db)
    await db.delete(ticketEvents)
    await db.delete(tickets)
    await insertRawTicket(db, 'ND-9')
    await insertRawTicket(db, 'ND-10')

    expect(await nextTicketCode(db)).toBe('ND-11')
  })
})

const insertRawTicket = (db: Db, code: string) =>
  db.insert(tickets).values({
    code,
    customerId: 'cus-vejthara',
    contractId: 'ma-2569-014',
    title: `ทดสอบ ${code}`,
    priority: 3,
    reportedAt: TEST_NOW.toISOString()
  })

const validBody = {
  customerId: 'cus-vejthara',
  contractId: 'ma-2569-014',
  title: 'Wi-Fi ห้องฉุกเฉินใช้งานไม่ได้',
  priority: 1,
  channel: 'phone',
  requiresOnsite: true
}

describe('POST /api/tickets', () => {
  let db: Db
  let app: ReturnType<typeof createApp>

  const post = (body: unknown, target = app) =>
    target.request('/api/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body)
    })

  const countRows = async () => ({
    tickets: (await db.select().from(tickets)).length,
    events: (await db.select().from(ticketEvents)).length
  })

  beforeEach(async () => {
    db = createTestDb()
    await seedBasic(db)
    app = createApp({ db, now: () => TEST_NOW })
  })

  it('AC-1/AC-3 สร้าง Ticket ที่ผูกกับลูกค้าและสัญญาที่ยังใช้งานอยู่', async () => {
    const res = await post(validBody)

    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.code).toBe('ND-2045')
    expect(body.code).toMatch(/^ND-\d+$/)
    expect(body.status).toBe('new')
    expect(body.reportedAt).toBe(TEST_NOW.toISOString())
    expect(body.channel).toBe('phone')
    expect(body.requiresOnsite).toBe(true)
    expect(body.contract.tier).toBe('premium')

    const detail = await (await app.request('/api/tickets/ND-2045')).json()
    expect(detail.events.map((e: { body: string }) => e.body)).toEqual(['รับแจ้งเหตุ ND-2045'])
  })

  it('Ticket ที่สร้างแล้วแสดงในรายการ', async () => {
    await post(validBody)
    const body = await (await app.request('/api/tickets')).json()

    expect(body.items.map((t: { code: string }) => t.code)).toContain('ND-2045')
  })

  it('AC-2 ตอบ 422 เมื่อสัญญาสิ้นสุดแล้ว พร้อมข้อความตาม design.md', async () => {
    const before = await countRows()
    const res = await post({
      ...validBody,
      customerId: 'cus-pruksa-foods',
      contractId: 'ma-2568-031'
    })

    expect(res.status).toBe(422)
    const body = await res.json()
    expect(body.error.code).toBe('CONTRACT_INACTIVE')
    expect(body.error.message).toBe(
      'บันทึกไม่ได้ สัญญา MA-2568-031 สิ้นสุดแล้วเมื่อ 30 ก.ย. 2569 เลือกสัญญาที่ยังใช้งานอยู่ หรือแจ้งผู้ดูแลลูกค้า'
    )
    expect(await countRows()).toEqual(before)
  })

  it('AC-2 วันสุดท้ายของสัญญา (23:30 น. เวลาไทย) ยังบันทึกได้', async () => {
    const lastDay = createApp({ db, now: () => new Date('2026-09-30T16:30:00.000Z') })
    const res = await post(
      { ...validBody, customerId: 'cus-pruksa-foods', contractId: 'ma-2568-031' },
      lastDay
    )

    expect(res.status).toBe(201)
  })

  it('AC-2 ตอบ 422 เมื่อสัญญาไม่ใช่ของลูกค้ารายนั้น', async () => {
    const before = await countRows()
    const res = await post({ ...validBody, contractId: 'ma-2569-003' })

    expect(res.status).toBe(422)
    const body = await res.json()
    expect(body.error.code).toBe('CONTRACT_CUSTOMER_MISMATCH')
    expect(body.error.message).toContain('MA-2569-003')
    expect(body.error.message).toContain('รพ.เวชธารา')
    expect(await countRows()).toEqual(before)
  })

  it('ตอบ 422 เมื่อไม่พบลูกค้าหรือสัญญา', async () => {
    const noCustomer = await post({ ...validBody, customerId: 'cus-unknown' })
    const noContract = await post({ ...validBody, contractId: 'ma-unknown' })

    expect(noCustomer.status).toBe(422)
    expect((await noCustomer.json()).error.code).toBe('CUSTOMER_NOT_FOUND')
    expect(noContract.status).toBe(422)
    expect((await noContract.json()).error.code).toBe('CONTRACT_NOT_FOUND')
  })

  it.each([
    ['ไม่ส่ง channel', { channel: undefined }],
    ['channel นอกรายการ', { channel: 'fax' }],
    ['priority เป็น 0', { priority: 0 }],
    ['priority เป็น 5', { priority: 5 }],
    ['priority ไม่ใช่จำนวนเต็ม', { priority: 2.5 }],
    ['title เป็นช่องว่างล้วน', { title: '   ' }],
    ['title ยาวเกิน 200 ตัวอักษร', { title: 'ก'.repeat(201) }],
    ['ไม่ส่ง contractId', { contractId: undefined }]
  ])('ตอบ 400 เมื่อข้อมูลไม่ครบหรือไม่ถูกต้อง: %s', async (_name, patch) => {
    const before = await countRows()
    const res = await post({ ...validBody, ...patch })

    expect(res.status).toBe(400)
    expect((await res.json()).error.code).toBe('VALIDATION_ERROR')
    expect(await countRows()).toEqual(before)
  })

  it('ตอบ 400 INVALID_JSON เมื่อ body ไม่ใช่ JSON', async () => {
    const res = await post('{not json')

    expect(res.status).toBe(400)
    expect((await res.json()).error.code).toBe('INVALID_JSON')
  })
})

describe('GET /api/tickets ค้นหาและกรอง (AC-4)', () => {
  let app: ReturnType<typeof createApp>

  beforeEach(async () => {
    const db = createTestDb()
    await seedBasic(db)
    app = createApp({ db, now: () => TEST_NOW })
  })

  const codes = async (query: string) => {
    const res = await app.request(`/api/tickets?${query}`)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.total).toBe(body.items.length)
    return (body.items as { code: string }[]).map((t) => t.code).sort()
  }

  it('ค้นด้วยเลข Ticket', async () => {
    expect(await codes('q=ND-2042')).toEqual(['ND-2042'])
  })

  it('ค้นด้วยเรื่อง ไม่สนตัวพิมพ์เล็กใหญ่', async () => {
    expect(await codes('q=Wi-Fi')).toEqual(['ND-2042'])
    expect(await codes('q=wi-fi')).toEqual(['ND-2042'])
  })

  it('ค้นด้วยชื่อลูกค้า', async () => {
    expect(await codes(`q=${encodeURIComponent('เวชธารา')}`)).toEqual(['ND-2038', 'ND-2042'])
  })

  it('ค้นด้วยเลขสัญญา', async () => {
    expect(await codes('q=MA-2569-014')).toEqual(['ND-2038', 'ND-2042'])
  })

  it('อักขระ % และ _ ใน q ไม่ใช่ Wildcard', async () => {
    expect(await codes(`q=${encodeURIComponent('%')}`)).toEqual([])
    expect(await codes('q=_')).toEqual([])
  })

  it('ไม่พบผลลัพธ์คืนรายการว่าง', async () => {
    expect(await codes('q=ไม่มีเรื่องนี้แน่นอน')).toEqual([])
  })

  it('กรองด้วย status, tier และ customerId', async () => {
    expect(await codes('status=acknowledged')).toEqual(['ND-2042'])
    expect(await codes('tier=premium')).toEqual(['ND-2038', 'ND-2042', 'ND-2044'])
    expect(await codes('tier=standard')).toEqual(['ND-2027', 'ND-2040'])
    expect(await codes('customerId=cus-napalai-logis')).toEqual(['ND-2044'])
    expect(await codes('status=resolved')).toEqual(['ND-2001'])
  })

  it('กรองหลายเงื่อนไขพร้อมกับค้นหา', async () => {
    expect(await codes('tier=premium&status=en_route')).toEqual(['ND-2038'])
    expect(await codes('q=VPN&customerId=cus-sriaksorn')).toEqual(['ND-2040'])
  })

  it.each(['tier=gold', 'status=xxx'])('ตอบ 400 เมื่อตัวกรองไม่ถูกต้อง: %s', async (query) => {
    const res = await app.request(`/api/tickets?${query}`)

    expect(res.status).toBe(400)
    expect((await res.json()).error.code).toBe('VALIDATION_ERROR')
  })
})
