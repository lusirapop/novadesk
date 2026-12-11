import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../app'
import type { Db } from '../../db/client'
import { engineers, ticketEvents, tickets } from '../../db/schema'
import { createTestDb, seedBasic, TEST_NOW } from '../../db/test-utils'

// ข้อมูลทดสอบจาก seedBasic (ดูสเปก docs/specs/dispatch.md)
// - ND-2042 Premium เวชธารา หน้างาน site-vejthara-opd ต้องไปหน้างาน รับแจ้ง 95 นาทีก่อน TEST_NOW (เหลือ 25 นาที)
// - ND-2038 Premium เวชธารา หน้างาน site-vejthara-admin ต้องไปหน้างาน มีช่างวิชัยอยู่แล้ว รับแจ้ง 130 นาทีก่อน
// - ND-2040 Standard ศรีอักษร ชลบุรี ต้องไปหน้างาน รับแจ้ง 24 นาทีก่อน
// - ND-2044 ไม่ต้องไปหน้างาน

type Suggestion = {
  engineer: { id: string; name: string; initials: string; team: string; status: string }
  distanceKm: number
  etaMinutes: number
  sameCustomer: boolean
  fitsSla: boolean
  lateByMinutes: number
}
type SuggestionsBody = {
  ticket: { code: string; siteId: string; onsiteRemainingMinutes: number }
  items: Suggestion[]
}
type DispatchBody = {
  id: number
  ticketId: number
  engineerId: string
  status: string
  createdAt: string
  updatedAt: string
  engineer?: { id: string; name: string; initials: string }
}

const THAI = /[฀-๿]/

const minutesBeforeNow = (minutes: number) =>
  new Date(TEST_NOW.getTime() - minutes * 60_000).toISOString()

describe('Dispatch API', () => {
  let db: Db
  let app: ReturnType<typeof createApp>

  beforeEach(async () => {
    // ตรึงเวลาให้ตายตัว (ไม่พึ่งเวลาปัจจุบัน) และส่ง now เข้า App ให้ตรงกับนาฬิกาที่ตรึงไว้
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(TEST_NOW)
    db = createTestDb()
    await seedBasic(db)
    app = createApp({ db, now: () => new Date() })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  // ---------- helpers ----------

  const getSuggestions = (code: string) => app.request(`/api/tickets/${code}/engineer-suggestions`)

  const postDispatch = (code: string, body: unknown) =>
    app.request(`/api/tickets/${code}/dispatches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })

  const patchDispatch = (id: string | number, body: unknown) =>
    app.request(`/api/dispatches/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })

  const expectError = async (res: Response, status: number, code: string) => {
    expect(res.status).toBe(status)
    const body = (await res.json()) as { error: { code: string; message: string } }
    expect(Object.keys(body)).toEqual(['error'])
    expect(body.error.code).toBe(code)
    expect(typeof body.error.message).toBe('string')
    expect(body.error.message.length).toBeGreaterThan(0)
    expect(body.error.message).toMatch(THAI)
  }

  // 404 ของ Resource ต้องบอกว่าไม่พบอะไร (ไม่ใช่ 404 ทั่วไปของ Route ที่ยังไม่มี Implementation)
  const expectResourceNotFound = async (res: Response, token: string) => {
    const copy = res.clone() // clone ก่อน expectError อ่าน body ไป
    await expectError(res, 404, 'NOT_FOUND')
    const body = (await copy.json()) as { error: { message: string } }
    expect(body.error.message).toContain(token)
    expect(body.error.message).not.toContain('/api/')
  }

  const suggestionsOf = async (code: string) => {
    const res = await getSuggestions(code)
    expect(res.status).toBe(200)
    return (await res.json()) as SuggestionsBody
  }

  const ticketRow = async (code: string) => {
    const [row] = await db.select().from(tickets).where(eq(tickets.code, code))
    if (!row) throw new Error(`ไม่พบ Ticket ${code} ในข้อมูลเทสต์`)
    return row
  }

  const eventsOf = async (code: string) => {
    const row = await ticketRow(code)
    return db
      .select()
      .from(ticketEvents)
      .where(eq(ticketEvents.ticketId, row.id))
      .orderBy(ticketEvents.id)
  }

  // ตาราง dispatches ยังไม่มีใน schema.ts จึงอ่านผ่าน raw SQL (ไม่ import schema ที่ยังไม่มี)
  const rawRows = async (query: ReturnType<typeof sql>) => {
    const rows = (await db.all(query)) as unknown[]
    return rows.map((row) => (Array.isArray(row) ? row : Object.values(row as object)))
  }
  const dispatchStatusInDb = async (id: number) => {
    const rows = await rawRows(sql`SELECT status FROM dispatches WHERE id = ${id}`)
    return rows[0]?.[0] as string | undefined
  }
  const dispatchCount = async (code: string) => {
    const row = await ticketRow(code)
    const rows = await rawRows(sql`SELECT COUNT(*) FROM dispatches WHERE ticket_id = ${row.id}`)
    return Number(rows[0]?.[0])
  }

  const setReportedMinutesAgo = async (code: string, minutes: number) => {
    await db
      .update(tickets)
      .set({ reportedAt: minutesBeforeNow(minutes) })
      .where(eq(tickets.code, code))
  }

  const createDispatch = async (code = 'ND-2042', engineerId = 'eng-pimchanok') => {
    const res = await postDispatch(code, { engineerId })
    expect(res.status).toBe(201)
    return (await res.json()) as DispatchBody
  }

  const advanceTo = async (id: number, target: 'en_route' | 'onsite' | 'done') => {
    const path = ['en_route', 'onsite', 'done'] as const
    for (const step of path.slice(0, path.indexOf(target) + 1)) {
      const res = await patchDispatch(id, { status: step })
      expect(res.status).toBe(200)
    }
  }

  // ---------- GET /api/tickets/:code/engineer-suggestions ----------

  describe('GET /api/tickets/:code/engineer-suggestions', () => {
    describe('AC-1 รายชื่อช่างที่ไม่ใช่ off เรียงตาม ETA', () => {
      it('ตอบ 200 พร้อมโครงสร้าง ticket และ items ตามสเปก', async () => {
        const body = await suggestionsOf('ND-2042')

        expect(body.ticket).toEqual({
          code: 'ND-2042',
          siteId: 'site-vejthara-opd',
          onsiteRemainingMinutes: 25
        })
        const first = body.items[0]!
        expect(Object.keys(first).sort()).toEqual(
          [
            'distanceKm',
            'engineer',
            'etaMinutes',
            'fitsSla',
            'lateByMinutes',
            'sameCustomer'
          ].sort()
        )
        expect(first.engineer).toEqual({
          id: 'eng-pimchanok',
          name: 'พิมพ์ชนก วงศ์ใหญ่',
          initials: 'พว',
          team: 'network',
          status: 'available'
        })
      })

      it('ไม่มีช่างสถานะ off ในรายการ และมีช่างที่เหลือครบ 8 คน', async () => {
        const body = await suggestionsOf('ND-2042')
        const ids = body.items.map((i) => i.engineer.id)

        expect(ids).not.toContain('eng-kittipong')
        expect(ids).not.toContain('eng-narong')
        expect(body.items.every((i) => i.engineer.status !== 'off')).toBe(true)
        expect([...ids].sort()).toEqual(
          [
            'eng-anan',
            'eng-malee',
            'eng-pimchanok',
            'eng-piyanuch',
            'eng-somchai',
            'eng-sukanya',
            'eng-thanakorn',
            'eng-wichai'
          ].sort()
        )
      })

      it('ช่างที่เพิ่งเปลี่ยนเป็น off ถูกตัดออกจากรายการ', async () => {
        await db.update(engineers).set({ status: 'off' }).where(eq(engineers.id, 'eng-pimchanok'))

        const body = await suggestionsOf('ND-2042')

        expect(body.items.map((i) => i.engineer.id)).not.toContain('eng-pimchanok')
        expect(body.items[0]!.engineer.id).toBe('eng-somchai')
      })

      it('แนะนำช่างที่ไปถึงเร็วที่สุดก่อน (ETA น้อยไปมาก) และ ETA ไม่ลดลงตลอดรายการ', async () => {
        const body = await suggestionsOf('ND-2042')
        const etas = body.items.map((i) => i.etaMinutes)

        // วิชัยเป็นช่างลูกค้าเดียวกันแต่ไม่ทัน SLA จึงไม่ถูกยกขึ้นก่อน ลำดับจึงเรียงตาม ETA ล้วน
        expect(etas).toEqual([...etas].sort((a, b) => a - b))
        expect(body.items.slice(0, 6).map((i) => i.engineer.id)).toEqual([
          'eng-pimchanok',
          'eng-somchai',
          'eng-sukanya',
          'eng-wichai',
          'eng-piyanuch',
          'eng-anan'
        ])
      })

      it('ETA เท่ากัน เรียงตามชื่อช่าง (พิมพ์ชนก ก่อน สมชาย / ปิยะนุช ก่อน อนันต์)', async () => {
        const body = await suggestionsOf('ND-2042')
        const ids = body.items.map((i) => i.engineer.id)

        expect(body.items.find((i) => i.engineer.id === 'eng-pimchanok')!.etaMinutes).toBe(
          body.items.find((i) => i.engineer.id === 'eng-somchai')!.etaMinutes
        )
        expect(ids.indexOf('eng-pimchanok')).toBeLessThan(ids.indexOf('eng-somchai'))
        expect(body.items.find((i) => i.engineer.id === 'eng-piyanuch')!.etaMinutes).toBe(
          body.items.find((i) => i.engineer.id === 'eng-anan')!.etaMinutes
        )
        expect(ids.indexOf('eng-piyanuch')).toBeLessThan(ids.indexOf('eng-anan'))
      })

      it('ช่างที่อยู่ไกลมาก (คนละลูกค้า) อยู่ท้ายรายการ', async () => {
        const body = await suggestionsOf('ND-2042')
        const ids = body.items.map((i) => i.engineer.id)

        expect(ids.slice(-2)).toEqual(['eng-malee', 'eng-thanakorn'])
      })
    })

    describe('AC-2 ระยะทางและ ETA ตามตัวอย่างในสเปก', () => {
      it('พิมพ์ชนก (available): ระยะ 2.174 กม. ETA 15 นาที', async () => {
        const item = (await suggestionsOf('ND-2042')).items.find(
          (i) => i.engineer.id === 'eng-pimchanok'
        )!

        expect(item.distanceKm).toBeCloseTo(2.174, 2)
        expect(item.etaMinutes).toBe(15)
      })

      it('สุกัญญา (available): ระยะ 4.843 กม. ETA 20 นาที', async () => {
        const item = (await suggestionsOf('ND-2042')).items.find(
          (i) => i.engineer.id === 'eng-sukanya'
        )!

        expect(item.distanceKm).toBeCloseTo(4.843, 2)
        expect(item.etaMinutes).toBe(20)
      })

      it('ปิยะนุช (busy): ระยะ 2.174 กม. ETA 45 นาที (เตรียมตัว 40 นาที)', async () => {
        const item = (await suggestionsOf('ND-2042')).items.find(
          (i) => i.engineer.id === 'eng-piyanuch'
        )!

        expect(item.distanceKm).toBeCloseTo(2.174, 2)
        expect(item.etaMinutes).toBe(45)
      })

      it('ระยะทางที่ตอบเป็นตัวเลข ไม่ใช่ข้อความ', async () => {
        const body = await suggestionsOf('ND-2042')

        expect(body.items.every((i) => typeof i.distanceKm === 'number')).toBe(true)
        expect(body.items.every((i) => Number.isInteger(i.etaMinutes))).toBe(true)
      })
    })

    describe('AC-3 ช่างของลูกค้ารายเดียวกัน', () => {
      it('วิชัย (en_route ไปหน้างานเวชธารา): ใช้ตำแหน่งหน้างานเป็นจุดเริ่ม ระยะ 0 กม. ETA 40 นาที', async () => {
        const item = (await suggestionsOf('ND-2042')).items.find(
          (i) => i.engineer.id === 'eng-wichai'
        )!

        expect(item.sameCustomer).toBe(true)
        expect(item.distanceKm).toBeCloseTo(0, 6)
        expect(item.etaMinutes).toBe(40)
      })

      it('ช่างอื่นที่ไม่ได้อยู่หน้างานของเวชธาราได้ sameCustomer เป็น false', async () => {
        const body = await suggestionsOf('ND-2042')

        for (const item of body.items) {
          expect(item.sameCustomer).toBe(item.engineer.id === 'eng-wichai')
        }
      })

      it('ช่างลูกค้าเดียวกันที่ไม่ทัน SLA ไม่ถูกยกขึ้นก่อน (วิชัยอยู่หลังพิมพ์ชนกและสุกัญญา)', async () => {
        const body = await suggestionsOf('ND-2042')
        const ids = body.items.map((i) => i.engineer.id)

        expect(ids.indexOf('eng-wichai')).toBeGreaterThan(ids.indexOf('eng-pimchanok'))
        expect(ids.indexOf('eng-wichai')).toBeGreaterThan(ids.indexOf('eng-sukanya'))
        expect(body.items.find((i) => i.engineer.id === 'eng-wichai')!.fitsSla).toBe(false)
      })

      it('ช่างลูกค้าเดียวกันที่ไปถึงทัน SLA ถูกยกขึ้นก่อน แม้ ETA มากกว่าช่างอื่น', async () => {
        await setReportedMinutesAgo('ND-2042', 60) // เหลือ 60 นาที วิชัย 40 ทัน

        const body = await suggestionsOf('ND-2042')

        expect(body.ticket.onsiteRemainingMinutes).toBe(60)
        expect(body.items[0]!.engineer.id).toBe('eng-wichai')
        expect(body.items[0]!.fitsSla).toBe(true)
        expect(body.items[0]!.sameCustomer).toBe(true)
        // ที่เหลือเรียงตาม ETA ตามปกติ
        expect(body.items.slice(1, 4).map((i) => i.engineer.id)).toEqual([
          'eng-pimchanok',
          'eng-somchai',
          'eng-sukanya'
        ])
      })

      it('ช่างลูกค้าเดียวกันสองคนที่ทัน SLA เท่ากัน เรียงตามชื่อ (ธนกร ก่อน วิชัย) และช่างที่ onsite ใช้เตรียมตัว 40 นาทีเหมือนกัน', async () => {
        await setReportedMinutesAgo('ND-2042', 60)
        await db
          .update(engineers)
          .set({ currentSiteId: 'site-vejthara-opd' })
          .where(eq(engineers.id, 'eng-thanakorn')) // สถานะ onsite

        const body = await suggestionsOf('ND-2042')
        const thanakorn = body.items.find((i) => i.engineer.id === 'eng-thanakorn')!

        expect(thanakorn.sameCustomer).toBe(true)
        expect(thanakorn.distanceKm).toBeCloseTo(0, 6)
        expect(thanakorn.etaMinutes).toBe(40)
        expect(body.items.slice(0, 2).map((i) => i.engineer.id)).toEqual([
          'eng-thanakorn',
          'eng-wichai'
        ])
      })

      it('ช่างไปหน้างานอื่นของลูกค้าเดียวกัน (ND-2038 อาคารอำนวยการ) ใช้ตำแหน่งหน้างานที่ช่างไปอยู่เป็นจุดเริ่ม และ sameCustomer เป็น true', async () => {
        const body = await suggestionsOf('ND-2038')
        const wichai = body.items.find((i) => i.engineer.id === 'eng-wichai')!

        expect(body.ticket.siteId).toBe('site-vejthara-admin')
        expect(wichai.sameCustomer).toBe(true)
        // ระยะระหว่างอาคารผู้ป่วยนอกกับอาคารอำนวยการ ประมาณ 0.12 กม. ETA = 1 + 40
        expect(wichai.distanceKm).toBeCloseTo(0.1245, 2)
        expect(wichai.etaMinutes).toBe(41)
      })
    })

    describe('AC-4 fitsSla และ lateByMinutes เทียบเวลาที่เหลือของขั้นถึงหน้างาน', () => {
      it('ND-2042 Premium รับแจ้ง 95 นาทีก่อน เหลือ 25 นาที (เป้าหมาย 120)', async () => {
        const body = await suggestionsOf('ND-2042')

        expect(body.ticket.onsiteRemainingMinutes).toBe(25)
      })

      it('ทัน SLA เมื่อ ETA น้อยกว่าเวลาที่เหลือ: พิมพ์ชนก 15 และสุกัญญา 20 ทัน lateBy 0', async () => {
        const body = await suggestionsOf('ND-2042')

        for (const id of ['eng-pimchanok', 'eng-sukanya']) {
          const item = body.items.find((i) => i.engineer.id === id)!
          expect(item.fitsSla).toBe(true)
          expect(item.lateByMinutes).toBe(0)
        }
      })

      it('ไม่ทัน SLA: ปิยะนุช ETA 45 ช้า 20 นาที, วิชัย ETA 40 ช้า 15 นาที', async () => {
        const body = await suggestionsOf('ND-2042')
        const piyanuch = body.items.find((i) => i.engineer.id === 'eng-piyanuch')!
        const wichai = body.items.find((i) => i.engineer.id === 'eng-wichai')!

        expect(piyanuch.fitsSla).toBe(false)
        expect(piyanuch.lateByMinutes).toBe(20)
        expect(wichai.fitsSla).toBe(false)
        expect(wichai.lateByMinutes).toBe(15)
      })

      it('ETA เท่ากับเวลาที่เหลือพอดี ถือว่าทัน (fitsSla = eta <= remaining)', async () => {
        await setReportedMinutesAgo('ND-2042', 105) // เหลือ 15 นาที

        const body = await suggestionsOf('ND-2042')
        const pimchanok = body.items.find((i) => i.engineer.id === 'eng-pimchanok')!

        expect(body.ticket.onsiteRemainingMinutes).toBe(15)
        expect(pimchanok.etaMinutes).toBe(15)
        expect(pimchanok.fitsSla).toBe(true)
        expect(pimchanok.lateByMinutes).toBe(0)
      })

      it('ETA เกินเวลาที่เหลือ 1 นาที ไม่ทันและ lateBy = 1', async () => {
        await setReportedMinutesAgo('ND-2042', 106) // เหลือ 14 นาที

        const body = await suggestionsOf('ND-2042')
        const pimchanok = body.items.find((i) => i.engineer.id === 'eng-pimchanok')!

        expect(pimchanok.fitsSla).toBe(false)
        expect(pimchanok.lateByMinutes).toBe(1)
      })

      it('Ticket ที่เกินเวลาถึงหน้างานแล้ว (เหลือติดลบ) ไม่มีช่างทัน และ lateBy = ETA + ส่วนที่เกิน', async () => {
        // ND-2038 Premium รับแจ้ง 130 นาทีก่อน เหลือ 120 - 130 = -10
        const body = await suggestionsOf('ND-2038')
        const pimchanok = body.items.find((i) => i.engineer.id === 'eng-pimchanok')!

        expect(body.ticket.onsiteRemainingMinutes).toBe(-10)
        expect(body.items.every((i) => !i.fitsSla)).toBe(true)
        expect(pimchanok.lateByMinutes).toBe(pimchanok.etaMinutes + 10)
        expect(body.items.find((i) => i.engineer.id === 'eng-wichai')!.lateByMinutes).toBe(51)
      })

      it('Ticket สัญญา Standard ใช้เป้าหมาย 240 นาที (ND-2040 รับแจ้ง 24 นาทีก่อน เหลือ 216)', async () => {
        const body = await suggestionsOf('ND-2040')

        expect(body.ticket.onsiteRemainingMinutes).toBe(216)
      })

      it('เป้าหมาย Premium 120, Standard 240, Basic 1440 นาที นับเวลานาฬิกา (ไม่ว่าตอบรับแล้วหรือยัง)', async () => {
        // ND-2042 รับแจ้ง 95 นาทีก่อน และตอบรับแล้ว: เปลี่ยนสัญญาเพื่อดูเป้าหมายแต่ละระดับ
        await db
          .update(tickets)
          .set({ contractId: 'ma-2569-021' })
          .where(eq(tickets.code, 'ND-2042'))
        expect((await suggestionsOf('ND-2042')).ticket.onsiteRemainingMinutes).toBe(240 - 95)

        await db
          .update(tickets)
          .set({ contractId: 'ma-2569-027' })
          .where(eq(tickets.code, 'ND-2042'))
        expect((await suggestionsOf('ND-2042')).ticket.onsiteRemainingMinutes).toBe(1440 - 95)

        // ND-2040 ยังไม่ตอบรับ ใช้สูตรเดียวกัน
        expect((await suggestionsOf('ND-2040')).ticket.onsiteRemainingMinutes).toBe(240 - 24)
      })

      it('เวลาที่เหลือคำนวณจากเวลาปัจจุบันที่ตรึงไว้ เลื่อนเวลาไป 10 นาทีแล้วเหลือน้อยลง 10 นาที', async () => {
        vi.setSystemTime(new Date(TEST_NOW.getTime() + 10 * 60_000))

        const body = await suggestionsOf('ND-2042')

        expect(body.ticket.onsiteRemainingMinutes).toBe(15)
      })
    })

    describe('Error ของ GET engineer-suggestions', () => {
      it('ตอบ 400 VALIDATION_ERROR เมื่อเลข Ticket ผิดรูปแบบ', async () => {
        await expectError(await getSuggestions('2042'), 400, 'VALIDATION_ERROR')
      })

      it('ตอบ 404 NOT_FOUND เมื่อไม่พบ Ticket', async () => {
        await expectResourceNotFound(await getSuggestions('ND-9999'), 'ND-9999')
      })

      it('ตอบ 422 ONSITE_NOT_REQUIRED เมื่อ Ticket ไม่ต้องไปหน้างาน (ND-2044)', async () => {
        await expectError(await getSuggestions('ND-2044'), 422, 'ONSITE_NOT_REQUIRED')
      })

      it('ตอบ 422 SITE_NOT_SET เมื่อ Ticket ที่ต้องไปหน้างานยังไม่มีหน้างาน', async () => {
        await db.update(tickets).set({ siteId: null }).where(eq(tickets.code, 'ND-2042'))

        await expectError(await getSuggestions('ND-2042'), 422, 'SITE_NOT_SET')
      })
    })
  })

  // ---------- POST /api/tickets/:code/dispatches ----------

  describe('POST /api/tickets/:code/dispatches', () => {
    describe('AC-5 ส่งช่างไปหน้างาน', () => {
      it('ตอบ 201 พร้อม Dispatch ที่สร้าง (status assigned) และข้อมูลช่าง', async () => {
        const row = await ticketRow('ND-2042')

        const res = await postDispatch('ND-2042', { engineerId: 'eng-pimchanok' })

        expect(res.status).toBe(201)
        const body = (await res.json()) as DispatchBody
        expect(typeof body.id).toBe('number')
        expect(body).toMatchObject({
          ticketId: row.id,
          engineerId: 'eng-pimchanok',
          status: 'assigned',
          createdAt: TEST_NOW.toISOString(),
          updatedAt: TEST_NOW.toISOString(),
          engineer: { id: 'eng-pimchanok', name: 'พิมพ์ชนก วงศ์ใหญ่', initials: 'พว' }
        })
      })

      it('บันทึก Dispatch ลงฐานข้อมูล 1 รายการ สถานะ assigned', async () => {
        const body = await createDispatch()

        expect(await dispatchCount('ND-2042')).toBe(1)
        expect(await dispatchStatusInDb(body.id)).toBe('assigned')
      })

      it('ตั้ง tickets.engineer_id เป็นช่างที่ส่งไป', async () => {
        expect((await ticketRow('ND-2042')).engineerId).toBeNull()

        await createDispatch('ND-2042', 'eng-sukanya')

        expect((await ticketRow('ND-2042')).engineerId).toBe('eng-sukanya')
      })

      it('Ticket ที่มีช่างเดิมอยู่ (ND-2038 วิชัย) ถูกเปลี่ยนเป็นช่างที่ส่งใหม่', async () => {
        expect((await ticketRow('ND-2038')).engineerId).toBe('eng-wichai')

        await createDispatch('ND-2038', 'eng-pimchanok')

        expect((await ticketRow('ND-2038')).engineerId).toBe('eng-pimchanok')
      })

      it('ไม่เปลี่ยน tickets.status (สเปกยังไม่ให้เปลี่ยนตามสถานะการส่งช่าง)', async () => {
        await createDispatch()

        expect((await ticketRow('ND-2042')).status).toBe('acknowledged')
      })

      it('สร้างเหตุการณ์ "ส่ง<ชื่อช่าง>ไปหน้างาน" ใน ticket_events 1 รายการ', async () => {
        const before = await eventsOf('ND-2042')

        await createDispatch('ND-2042', 'eng-pimchanok')

        const after = await eventsOf('ND-2042')
        expect(after).toHaveLength(before.length + 1)
        const body = after.at(-1)!.body
        expect(body.startsWith('ส่ง')).toBe(true)
        expect(body).toContain('พิมพ์ชนก')
        expect(body.endsWith('ไปหน้างาน')).toBe(true)
        expect(after.at(-1)!.createdAt).toBe(TEST_NOW.toISOString())
      })

      it('ส่งช่างของ Ticket หนึ่งไม่กระทบ Ticket อื่น (ND-2040 ส่งได้ขณะ ND-2042 ยังไม่จบ)', async () => {
        await createDispatch('ND-2042', 'eng-pimchanok')

        const res = await postDispatch('ND-2040', { engineerId: 'eng-somchai' })

        expect(res.status).toBe(201)
        expect(await dispatchCount('ND-2040')).toBe(1)
      })

      it('ส่งช่างที่กำลังทำงานอื่น (busy, en_route, onsite) ได้ ไม่ใช่เหตุให้ปฏิเสธ', async () => {
        for (const id of ['eng-piyanuch', 'eng-wichai', 'eng-thanakorn']) {
          const code =
            id === 'eng-piyanuch' ? 'ND-2042' : id === 'eng-wichai' ? 'ND-2040' : 'ND-2038'
          const res = await postDispatch(code, { engineerId: id })
          expect(res.status).toBe(201)
        }
      })
    })

    describe('AC-5 ส่งช่างที่ยังไม่จบได้ครั้งละ 1 รายการ', () => {
      it('ตอบ 409 DISPATCH_ALREADY_ACTIVE เมื่อส่งซ้ำขณะ assigned และไม่สร้างข้อมูลเพิ่ม', async () => {
        await createDispatch('ND-2042', 'eng-pimchanok')
        const events = await eventsOf('ND-2042')

        const res = await postDispatch('ND-2042', { engineerId: 'eng-sukanya' })

        await expectError(res, 409, 'DISPATCH_ALREADY_ACTIVE')
        expect(await dispatchCount('ND-2042')).toBe(1)
        expect(await eventsOf('ND-2042')).toHaveLength(events.length)
        expect((await ticketRow('ND-2042')).engineerId).toBe('eng-pimchanok')
      })

      it('ส่งช่างคนเดิมซ้ำก็ตอบ 409 เช่นกัน', async () => {
        await createDispatch('ND-2042', 'eng-pimchanok')

        await expectError(
          await postDispatch('ND-2042', { engineerId: 'eng-pimchanok' }),
          409,
          'DISPATCH_ALREADY_ACTIVE'
        )
      })

      it.each(['en_route', 'onsite'] as const)(
        'ตอบ 409 เมื่อ Dispatch เดิมอยู่สถานะ %s (ยังไม่ done)',
        async (state) => {
          const first = await createDispatch()
          await advanceTo(first.id, state)

          await expectError(
            await postDispatch('ND-2042', { engineerId: 'eng-sukanya' }),
            409,
            'DISPATCH_ALREADY_ACTIVE'
          )
        }
      )

      it('ส่งช่างใหม่ได้หลัง Dispatch เดิมเป็น done และ engineer_id เปลี่ยนเป็นช่างใหม่', async () => {
        const first = await createDispatch('ND-2042', 'eng-pimchanok')
        await advanceTo(first.id, 'done')

        const res = await postDispatch('ND-2042', { engineerId: 'eng-sukanya' })

        expect(res.status).toBe(201)
        const second = (await res.json()) as DispatchBody
        expect(second.id).not.toBe(first.id)
        expect(second.status).toBe('assigned')
        expect(await dispatchCount('ND-2042')).toBe(2)
        expect((await ticketRow('ND-2042')).engineerId).toBe('eng-sukanya')
      })

      it('ตรวจ 409 ก่อนสร้างเหตุการณ์ใหม่: หลัง done แล้วส่งใหม่ ได้เหตุการณ์ "ส่ง...ไปหน้างาน" เพิ่มอีก 1 รายการ', async () => {
        const first = await createDispatch('ND-2042', 'eng-pimchanok')
        await advanceTo(first.id, 'done')
        const before = await eventsOf('ND-2042')

        await createDispatch('ND-2042', 'eng-sukanya')

        const after = await eventsOf('ND-2042')
        expect(after).toHaveLength(before.length + 1)
        expect(after.at(-1)!.body).toContain('สุกัญญา')
      })
    })

    describe('Error ของ POST dispatches', () => {
      it('ตอบ 400 VALIDATION_ERROR เมื่อไม่ส่ง engineerId', async () => {
        await expectError(await postDispatch('ND-2042', {}), 400, 'VALIDATION_ERROR')
      })

      it('ตอบ 400 VALIDATION_ERROR เมื่อ engineerId เป็นข้อความว่าง', async () => {
        await expectError(
          await postDispatch('ND-2042', { engineerId: '' }),
          400,
          'VALIDATION_ERROR'
        )
      })

      it('ตอบ 400 VALIDATION_ERROR เมื่อ engineerId ไม่ใช่ข้อความ', async () => {
        await expectError(
          await postDispatch('ND-2042', { engineerId: 123 }),
          400,
          'VALIDATION_ERROR'
        )
      })

      it('ตอบ 404 NOT_FOUND เมื่อไม่พบ Ticket', async () => {
        await expectResourceNotFound(
          await postDispatch('ND-9999', { engineerId: 'eng-pimchanok' }),
          'ND-9999'
        )
      })

      it('ตอบ 422 ONSITE_NOT_REQUIRED เมื่อ Ticket ไม่ต้องไปหน้างาน (ND-2044) และไม่สร้างข้อมูล', async () => {
        const events = await eventsOf('ND-2044')

        const res = await postDispatch('ND-2044', { engineerId: 'eng-pimchanok' })

        await expectError(res, 422, 'ONSITE_NOT_REQUIRED')
        expect(await dispatchCount('ND-2044')).toBe(0)
        expect(await eventsOf('ND-2044')).toHaveLength(events.length)
        expect((await ticketRow('ND-2044')).engineerId).toBe('eng-piyanuch')
      })

      it('ตอบ 422 ENGINEER_NOT_FOUND เมื่อไม่พบช่าง และไม่สร้างข้อมูล', async () => {
        const events = await eventsOf('ND-2042')

        const res = await postDispatch('ND-2042', { engineerId: 'eng-ghost' })

        await expectError(res, 422, 'ENGINEER_NOT_FOUND')
        expect(await dispatchCount('ND-2042')).toBe(0)
        expect(await eventsOf('ND-2042')).toHaveLength(events.length)
        expect((await ticketRow('ND-2042')).engineerId).toBeNull()
      })

      it('ตอบ 422 ENGINEER_OFF_DUTY เมื่อช่างสถานะ off และไม่สร้างข้อมูล', async () => {
        const events = await eventsOf('ND-2042')

        const res = await postDispatch('ND-2042', { engineerId: 'eng-kittipong' })

        await expectError(res, 422, 'ENGINEER_OFF_DUTY')
        expect(await dispatchCount('ND-2042')).toBe(0)
        expect(await eventsOf('ND-2042')).toHaveLength(events.length)
        expect((await ticketRow('ND-2042')).engineerId).toBeNull()
      })

      it('ส่งช่างให้ Ticket ที่ไม่มีหน้างานแต่ต้องไปหน้างานได้ (สเปกไม่ได้ห้ามที่ POST)', async () => {
        await db.update(tickets).set({ siteId: null }).where(eq(tickets.code, 'ND-2042'))

        const res = await postDispatch('ND-2042', { engineerId: 'eng-pimchanok' })

        expect(res.status).toBe(201)
      })
    })
  })

  // ---------- PATCH /api/dispatches/:id ----------

  describe('PATCH /api/dispatches/:id', () => {
    describe('AC-6 เปลี่ยนสถานะตามลำดับ assigned -> en_route -> onsite -> done', () => {
      it('เดินครบลำดับได้ทุกขั้น ตอบ 200 พร้อม Dispatch หลังเปลี่ยนสถานะ', async () => {
        const created = await createDispatch('ND-2042', 'eng-pimchanok')

        for (const status of ['en_route', 'onsite', 'done'] as const) {
          const res = await patchDispatch(created.id, { status })
          expect(res.status).toBe(200)
          const body = (await res.json()) as DispatchBody
          expect(body).toMatchObject({
            id: created.id,
            ticketId: created.ticketId,
            engineerId: 'eng-pimchanok',
            status
          })
          expect(await dispatchStatusInDb(created.id)).toBe(status)
        }
      })

      it('updatedAt เปลี่ยนเป็นเวลาปัจจุบัน ส่วน createdAt คงเดิม', async () => {
        const created = await createDispatch()
        const later = new Date(TEST_NOW.getTime() + 15 * 60_000)
        vi.setSystemTime(later)

        const res = await patchDispatch(created.id, { status: 'en_route' })

        const body = (await res.json()) as DispatchBody
        expect(body.createdAt).toBe(TEST_NOW.toISOString())
        expect(body.updatedAt).toBe(later.toISOString())
      })

      it('เมื่อเป็น onsite บันทึก tickets.onsite_at = เวลาปัจจุบัน (TEST_NOW)', async () => {
        const created = await createDispatch()
        expect((await ticketRow('ND-2042')).onsiteAt).toBeNull()

        await patchDispatch(created.id, { status: 'en_route' })
        expect((await ticketRow('ND-2042')).onsiteAt).toBeNull()

        await patchDispatch(created.id, { status: 'onsite' })

        expect((await ticketRow('ND-2042')).onsiteAt).toBe(TEST_NOW.toISOString())
      })

      it('onsite_at เป็นเวลาที่เปลี่ยนสถานะจริง เมื่อเวลาเดินไปแล้ว', async () => {
        const created = await createDispatch()
        await patchDispatch(created.id, { status: 'en_route' })
        const arrival = new Date(TEST_NOW.getTime() + 20 * 60_000)
        vi.setSystemTime(arrival)

        await patchDispatch(created.id, { status: 'onsite' })

        expect((await ticketRow('ND-2042')).onsiteAt).toBe(arrival.toISOString())
      })

      it('onsite -> done ไม่แก้ onsite_at ที่บันทึกไว้แล้ว', async () => {
        const created = await createDispatch()
        await advanceTo(created.id, 'onsite')
        vi.setSystemTime(new Date(TEST_NOW.getTime() + 60 * 60_000))

        await patchDispatch(created.id, { status: 'done' })

        expect((await ticketRow('ND-2042')).onsiteAt).toBe(TEST_NOW.toISOString())
      })

      it('assigned -> en_route สร้างเหตุการณ์ "<ชื่อช่าง> กำลังเดินทางไปหน้างาน"', async () => {
        const created = await createDispatch('ND-2042', 'eng-pimchanok')
        const before = await eventsOf('ND-2042')

        await patchDispatch(created.id, { status: 'en_route' })

        const after = await eventsOf('ND-2042')
        expect(after).toHaveLength(before.length + 1)
        expect(after.at(-1)!.body).toBe('พิมพ์ชนก วงศ์ใหญ่ กำลังเดินทางไปหน้างาน')
        expect(after.at(-1)!.createdAt).toBe(TEST_NOW.toISOString())
      })

      it('en_route -> onsite สร้างเหตุการณ์ "<ชื่อช่าง> ถึงหน้างานแล้ว"', async () => {
        const created = await createDispatch('ND-2042', 'eng-pimchanok')
        await patchDispatch(created.id, { status: 'en_route' })
        const before = await eventsOf('ND-2042')

        await patchDispatch(created.id, { status: 'onsite' })

        const after = await eventsOf('ND-2042')
        expect(after).toHaveLength(before.length + 1)
        expect(after.at(-1)!.body).toBe('พิมพ์ชนก วงศ์ใหญ่ ถึงหน้างานแล้ว')
      })

      it('onsite -> done สร้างเหตุการณ์ "<ชื่อช่าง> ทำงานที่หน้างานเสร็จ"', async () => {
        const created = await createDispatch('ND-2042', 'eng-pimchanok')
        await advanceTo(created.id, 'onsite')
        const before = await eventsOf('ND-2042')

        await patchDispatch(created.id, { status: 'done' })

        const after = await eventsOf('ND-2042')
        expect(after).toHaveLength(before.length + 1)
        expect(after.at(-1)!.body).toBe('พิมพ์ชนก วงศ์ใหญ่ ทำงานที่หน้างานเสร็จ')
      })

      it('เหตุการณ์ถูกบันทึกกับ Ticket ของ Dispatch นั้นเท่านั้น', async () => {
        const created = await createDispatch('ND-2042', 'eng-pimchanok')
        const other = await eventsOf('ND-2040')

        await advanceTo(created.id, 'done')

        expect(await eventsOf('ND-2040')).toHaveLength(other.length)
        // 1 (รับแจ้ง) + 1 (ส่งช่าง) + 3 (เปลี่ยนสถานะ)
        expect(await eventsOf('ND-2042')).toHaveLength(5)
      })
    })

    describe('AC-6 เปลี่ยนสถานะผิดลำดับ ตอบ 409 INVALID_TRANSITION', () => {
      const order = ['assigned', 'en_route', 'onsite', 'done'] as const
      const invalidPairs = order.flatMap((from, fi) =>
        order
          .map((to, ti) => ({ from, to, ti }))
          .filter(({ ti }) => ti !== fi + 1)
          .map(({ to }) => [from, to] as const)
      )

      it('ชุดกรณีไม่ถูกต้องที่ทดสอบมี 13 คู่ (16 คู่ - 3 การเปลี่ยนที่ถูกต้อง)', () => {
        expect(invalidPairs).toHaveLength(13)
      })

      it.each(invalidPairs)(
        'จาก %s ไปเป็น %s ตอบ 409 และไม่เปลี่ยนสถานะ ไม่สร้างเหตุการณ์ ไม่แก้ onsite_at',
        async (from, to) => {
          const created = await createDispatch()
          if (from !== 'assigned') await advanceTo(created.id, from)
          const events = await eventsOf('ND-2042')
          const onsiteAt = (await ticketRow('ND-2042')).onsiteAt

          const res = await patchDispatch(created.id, { status: to })

          await expectError(res, 409, 'INVALID_TRANSITION')
          expect(await dispatchStatusInDb(created.id)).toBe(from)
          expect(await eventsOf('ND-2042')).toHaveLength(events.length)
          expect((await ticketRow('ND-2042')).onsiteAt).toBe(onsiteAt)
        }
      )

      it('ข้ามขั้น assigned -> onsite ไม่บันทึก onsite_at ของ Ticket', async () => {
        const created = await createDispatch()

        await patchDispatch(created.id, { status: 'onsite' })

        expect((await ticketRow('ND-2042')).onsiteAt).toBeNull()
      })

      it('Dispatch ที่ done แล้วเปลี่ยนสถานะต่อไม่ได้อีก', async () => {
        const created = await createDispatch()
        await advanceTo(created.id, 'done')

        for (const status of ['assigned', 'en_route', 'onsite', 'done']) {
          await expectError(await patchDispatch(created.id, { status }), 409, 'INVALID_TRANSITION')
        }
      })
    })

    describe('Error ของ PATCH dispatches', () => {
      it.each(['abc', '12abc'])(
        'ตอบ 400 VALIDATION_ERROR เมื่อ id เป็น "%s" (ไม่ใช่ตัวเลข)',
        async (id) => {
          await expectError(
            await patchDispatch(id, { status: 'en_route' }),
            400,
            'VALIDATION_ERROR'
          )
        }
      )

      it.each(['cancelled', 'ASSIGNED', '', 'assigned '])(
        'ตอบ 400 VALIDATION_ERROR เมื่อ status เป็น "%s" ซึ่งไม่อยู่ในรายการ',
        async (status) => {
          const created = await createDispatch()

          await expectError(await patchDispatch(created.id, { status }), 400, 'VALIDATION_ERROR')
          expect(await dispatchStatusInDb(created.id)).toBe('assigned')
        }
      )

      it('ตอบ 400 VALIDATION_ERROR เมื่อไม่ส่ง status', async () => {
        const created = await createDispatch()

        await expectError(await patchDispatch(created.id, {}), 400, 'VALIDATION_ERROR')
      })

      it('ตอบ 400 VALIDATION_ERROR เมื่อ status ไม่ใช่ข้อความ', async () => {
        const created = await createDispatch()

        await expectError(await patchDispatch(created.id, { status: 1 }), 400, 'VALIDATION_ERROR')
      })

      it('ตอบ 404 NOT_FOUND เมื่อไม่พบ Dispatch', async () => {
        await expectResourceNotFound(await patchDispatch(9999, { status: 'en_route' }), '9999')
      })

      it('ตอบ 404 NOT_FOUND เมื่อยังไม่เคยมี Dispatch ใดเลย (id 1)', async () => {
        await expectResourceNotFound(await patchDispatch(1, { status: 'en_route' }), '1')
      })
    })
  })
})
