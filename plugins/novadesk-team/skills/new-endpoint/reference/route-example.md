# ตัวอย่างต้นแบบ: POST /api/tickets (โมดูล tickets)

คัดจากโค้ดจริงใน `apps/api/src/modules/tickets/` ใช้เป็นแบบของ Schema, Route, Service และเทสต์

## 1. Schema (`ticket-schema.ts`)

ข้อความ Error ภาษาไทยอยู่ใน Schema เลย และ export Type จาก Schema เดียวกันเพื่อใช้ซ้ำใน Service

```ts
import { z } from 'zod'
import { TICKET_CHANNELS } from '../../db/schema'

export const createTicketInput = z.object({
  customerId: z.string('ต้องเลือกลูกค้า').min(1, 'ต้องเลือกลูกค้า'),
  contractId: z.string('ต้องเลือกสัญญา').min(1, 'ต้องเลือกสัญญา'),
  title: z.string('ต้องระบุเรื่อง').trim().min(1, 'ต้องระบุเรื่อง').max(200, 'เรื่องยาวเกิน 200 ตัวอักษร'),
  priority: z.number().int().min(1, 'ระดับความสำคัญต้องเป็น 1-4').max(4, 'ระดับความสำคัญต้องเป็น 1-4'),
  channel: z.enum(TICKET_CHANNELS, 'ต้องเลือกช่องทางแจ้ง (phone, email, line หรือ portal)'),
  requiresOnsite: z.boolean().default(false)
})

export type CreateTicketInput = z.infer<typeof createTicketInput>
```

## 2. Route (`ticket-routes.ts`)

Route บาง: ตรวจ Input ด้วย `parseOrThrow` (ไม่ผ่านได้ 400 VALIDATION_ERROR) แล้วเรียก Service
รับ `db` และ `now` จากภายนอก เพื่อให้เทสต์ส่งฐานข้อมูล in-memory และเวลาคงที่ได้

```ts
export const ticketRoutes = (db: Db, now: () => Date) =>
  new Hono().post('/', async (c) => {
    const body: unknown = await c.req.json().catch(() => {
      throw new AppError(400, 'INVALID_JSON', 'อ่านข้อมูลไม่ได้ ตรวจว่าส่ง JSON ที่ถูกต้อง')
    })
    const input = parseOrThrow(createTicketInput, body)
    return c.json(await createTicket(db, input, now()), 201)
  })
```

## 3. Service (`ticket-service.ts`)

ตรวจกฎธุรกิจทั้งหมด **ก่อน** เขียนข้อมูล จึงไม่มีข้อมูลค้างเมื่อตอบ Error
กฎธุรกิจที่ละเมิดโยน `unprocessable(code, message)` (422) จาก `lib/errors.ts`

```ts
export const createTicket = async (db: Db, input: CreateTicketInput, now: Date) => {
  const [contract] = await db.select().from(contracts).where(eq(contracts.id, input.contractId))
  if (!contract) {
    throw unprocessable(
      'CONTRACT_NOT_FOUND',
      `บันทึกไม่ได้ ไม่พบสัญญารหัส ${input.contractId} เลือกสัญญาจากรายการอีกครั้ง`
    )
  }
  const today = toThaiDateString(now)
  if (!isContractActive(contract, today)) {
    throw unprocessable(
      'CONTRACT_INACTIVE',
      `บันทึกไม่ได้ สัญญา ${contract.number} สิ้นสุดแล้วเมื่อ ${formatThaiDate(contract.endDate)} เลือกสัญญาที่ยังใช้งานอยู่ หรือแจ้งผู้ดูแลลูกค้า`
    )
  }

  const code = await nextTicketCode(db)
  const [ticket] = await db
    .insert(tickets)
    .values({ ...input, code, status: 'new', reportedAt: now.toISOString() })
    .returning()
  if (!ticket) throw new Error('บันทึก Ticket ไม่สำเร็จ')
  return { ...ticket, contract }
}
```

## 4. เทสต์ (`tickets.test.ts`)

ใช้ `app.request()` กับฐานข้อมูล in-memory ที่สร้างใหม่ทุกเทสต์ และเวลาคงที่ `TEST_NOW`
กรณี Error ตรวจทั้ง status, `error.code`, ข้อความ และว่าไม่มีข้อมูลค้างในฐาน

```ts
describe('POST /api/tickets', () => {
  let db: Db
  let app: ReturnType<typeof createApp>

  beforeEach(async () => {
    db = createTestDb()
    await seedBasic(db)
    app = createApp({ db, now: () => TEST_NOW })
  })

  const post = (body: unknown) =>
    app.request('/api/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })

  it('สร้าง Ticket ที่ผูกกับลูกค้าและสัญญาที่ยังใช้งานอยู่', async () => {
    const res = await post(validBody)

    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.code).toBe('ND-2045')
    expect(body.status).toBe('new')
  })

  it('ตอบ 422 เมื่อสัญญาสิ้นสุดแล้ว และไม่มี Ticket ใหม่ในฐานข้อมูล', async () => {
    const before = (await db.select().from(tickets)).length
    const res = await post({
      ...validBody,
      customerId: 'cus-pruksa-foods',
      contractId: 'ma-2568-031'
    })

    expect(res.status).toBe(422)
    expect((await res.json()).error.code).toBe('CONTRACT_INACTIVE')
    expect((await db.select().from(tickets)).length).toBe(before)
  })
})
```
