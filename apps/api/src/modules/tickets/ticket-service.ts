import { and, asc, eq, ne, or, sql, type SQL } from 'drizzle-orm'
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core'
import type { Db } from '../../db/client'
import { contracts, customers, engineers, sites, ticketEvents, tickets } from '../../db/schema'
import { notFound, unprocessable } from '../../lib/errors'
import { formatThaiDate, toThaiDateString } from '../../lib/thai-date'
import { isContractActive } from '../contracts/contract-service'
import { loadSlaContext, slaOf, toSlaSummary } from '../sla/sla-context'
import { toTicketRow } from './format-ticket'
import { nextTicketCode } from './ticket-code'
import type { CreateTicketInput, ListTicketsQuery } from './ticket-schema'
import { sortByNextSla } from './ticket-sort'

const ticketRows = (db: Db) =>
  db
    .select({ ticket: tickets, customer: customers, contract: contracts, engineer: engineers })
    .from(tickets)
    .innerJoin(customers, eq(tickets.customerId, customers.id))
    .innerJoin(contracts, eq(tickets.contractId, contracts.id))
    .leftJoin(engineers, eq(tickets.engineerId, engineers.id))

/** LIKE แบบมี ESCAPE เพื่อให้ % และ _ ในคำค้นเป็นตัวอักษรธรรมดา (ไม่สนตัวพิมพ์เล็กใหญ่สำหรับ ASCII) */
const contains = (column: SQLiteColumn, term: string) => {
  const escaped = term.replace(/[\\%_]/g, (ch) => `\\${ch}`)
  return sql`${column} like ${`%${escaped}%`} escape '\\'`
}

/**
 * รายการ Ticket พร้อมค้นหาและตัวกรอง เรียงตามเวลาที่เหลือของ SLA ขั้นถัดไป
 * ไม่ระบุ status จะคืนเฉพาะ Ticket ที่ยังไม่ปิด SLA คำนวณด้วย SLA Engine (เวลาทำการ วันหยุด และหยุดนับ)
 */
export const listTickets = async (db: Db, now: Date, filter: ListTicketsQuery = {}) => {
  const conditions: (SQL | undefined)[] = [
    filter.status ? eq(tickets.status, filter.status) : ne(tickets.status, 'resolved'),
    filter.tier ? eq(contracts.tier, filter.tier) : undefined,
    filter.customerId ? eq(tickets.customerId, filter.customerId) : undefined
  ]
  if (filter.q) {
    conditions.push(
      or(
        contains(tickets.code, filter.q),
        contains(tickets.title, filter.q),
        contains(customers.name, filter.q),
        contains(contracts.number, filter.q)
      )
    )
  }
  const rows = await ticketRows(db).where(and(...conditions))
  const context = await loadSlaContext(
    db,
    rows.map((row) => row.ticket.id)
  )
  return sortByNextSla(rows.map((row) => toTicketRow(row, now, context)))
}

/**
 * สร้าง Ticket ใหม่พร้อมบันทึกเหตุการณ์ "รับแจ้งเหตุ"
 *
 * ขั้นตอน
 * 1. ตรวจว่ามีลูกค้าและสัญญา และสัญญาเป็นของลูกค้ารายนั้น (422 ถ้าไม่ผ่าน)
 * 2. ตรวจว่าสัญญายังใช้งานอยู่ ณ วันที่รับแจ้งตามเวลาประเทศไทย (422 ถ้าไม่ผ่าน)
 * 3. ออกเลข Ticket ถัดไปด้วย nextTicketCode แล้วบันทึก Ticket สถานะ new พร้อมเวลารับแจ้ง
 * 4. บันทึกเหตุการณ์ของระบบใน ticket_events
 * ตรวจทุกเงื่อนไขก่อนเขียนข้อมูล จึงไม่มีข้อมูลค้างเมื่อตอบ 422
 */
export const createTicket = async (db: Db, input: CreateTicketInput, now: Date) => {
  const reportedAt = now.toISOString()

  const [customer] = await db.select().from(customers).where(eq(customers.id, input.customerId))
  if (!customer) {
    throw unprocessable(
      'CUSTOMER_NOT_FOUND',
      `บันทึกไม่ได้ ไม่พบลูกค้ารหัส ${input.customerId} เลือกลูกค้าจากรายการอีกครั้ง`
    )
  }

  const [contract] = await db.select().from(contracts).where(eq(contracts.id, input.contractId))
  if (!contract) {
    throw unprocessable(
      'CONTRACT_NOT_FOUND',
      `บันทึกไม่ได้ ไม่พบสัญญารหัส ${input.contractId} เลือกสัญญาจากรายการอีกครั้ง`
    )
  }

  if (contract.customerId !== customer.id) {
    throw unprocessable(
      'CONTRACT_CUSTOMER_MISMATCH',
      `บันทึกไม่ได้ สัญญา ${contract.number} ไม่ใช่สัญญาของ${customer.name} เลือกสัญญาของลูกค้ารายนี้`
    )
  }

  const today = toThaiDateString(now)
  if (!isContractActive(contract, today)) {
    const message =
      today < contract.startDate
        ? `บันทึกไม่ได้ สัญญา ${contract.number} จะเริ่มเมื่อ ${formatThaiDate(contract.startDate)} เลือกสัญญาที่ยังใช้งานอยู่ หรือแจ้งผู้ดูแลลูกค้า`
        : `บันทึกไม่ได้ สัญญา ${contract.number} สิ้นสุดแล้วเมื่อ ${formatThaiDate(contract.endDate)} เลือกสัญญาที่ยังใช้งานอยู่ หรือแจ้งผู้ดูแลลูกค้า`
    throw unprocessable('CONTRACT_INACTIVE', message)
  }

  const code = await nextTicketCode(db)

  const [ticket] = await db
    .insert(tickets)
    .values({
      code,
      customerId: input.customerId,
      contractId: input.contractId,
      siteId: input.siteId ?? null,
      title: input.title,
      description: input.description ?? '',
      priority: input.priority,
      channel: input.channel,
      requiresOnsite: input.requiresOnsite,
      status: 'new',
      reportedAt
    })
    .returning()
  if (!ticket) throw new Error('บันทึก Ticket ไม่สำเร็จ')

  await db.insert(ticketEvents).values({
    ticketId: ticket.id,
    kind: 'system',
    author: 'ระบบ',
    body: `รับแจ้งเหตุ ${ticket.code}`,
    createdAt: reportedAt
  })

  return { ...ticket, contract }
}

/** รายละเอียด Ticket พร้อมลูกค้า สัญญา หน้างาน ช่าง SLA และประวัติ */
export const getTicketByCode = async (db: Db, code: string, now: Date) => {
  const [row] = await ticketRows(db).where(eq(tickets.code, code))
  if (!row) throw notFound(`ไม่พบ Ticket ${code} ตรวจเลข Ticket อีกครั้ง`)

  const [site] = row.ticket.siteId
    ? await db.select().from(sites).where(eq(sites.id, row.ticket.siteId))
    : []
  const events = await db
    .select()
    .from(ticketEvents)
    .where(eq(ticketEvents.ticketId, row.ticket.id))
    .orderBy(asc(ticketEvents.createdAt), asc(ticketEvents.id))

  const context = await loadSlaContext(db, [row.ticket.id])
  const sla = slaOf(row.ticket, row.contract.tier, context, now)

  return {
    ...row.ticket,
    customer: row.customer,
    contract: row.contract,
    site: site ?? null,
    engineer: row.engineer,
    sla: toSlaSummary(sla),
    slaSteps: { steps: sla.steps, currentIndex: sla.currentIndex },
    events
  }
}
