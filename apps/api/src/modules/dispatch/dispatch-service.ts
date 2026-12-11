import { and, eq, isNull, ne } from 'drizzle-orm'
import type { Db } from '../../db/client'
import {
  contracts,
  dispatches,
  engineers,
  sites,
  ticketEvents,
  tickets,
  type ContractTier,
  type DispatchStatus
} from '../../db/schema'
import { conflict, notFound, unprocessable } from '../../lib/errors'
import type { CreateDispatchInput } from './dispatch-schema'
import { etaMinutes, haversineKm } from './eta'

// เป้าหมายขั้น "ถึงหน้างาน" (นาที) ใช้ค่าเดียวกับ legacy/sla.ts ไปก่อน (นับเวลานาฬิกา)
// SLA ตามเวลาทำการเป็นงานวันที่ 3
const ONSITE_TARGET_MINUTES: Record<ContractTier, number> = {
  premium: 120,
  standard: 240,
  basic: 1440
}

// ลำดับสถานะที่อนุญาต: assigned → en_route → onsite → done
const NEXT_STATUS: Record<DispatchStatus, DispatchStatus | null> = {
  assigned: 'en_route',
  en_route: 'onsite',
  onsite: 'done',
  done: null
}

const STATUS_EVENT: Record<Exclude<DispatchStatus, 'assigned'>, (name: string) => string> = {
  en_route: (name) => `${name} กำลังเดินทางไปหน้างาน`,
  onsite: (name) => `${name} ถึงหน้างานแล้ว`,
  done: (name) => `${name} ทำงานที่หน้างานเสร็จ`
}

const ON_THE_MOVE: readonly string[] = ['en_route', 'onsite']

const firstName = (fullName: string) => fullName.split(' ')[0] ?? fullName

const findTicket = async (db: Db, code: string) => {
  const [row] = await db
    .select({ ticket: tickets, contract: contracts })
    .from(tickets)
    .innerJoin(contracts, eq(tickets.contractId, contracts.id))
    .where(eq(tickets.code, code))
  if (!row) throw notFound(`ไม่พบ Ticket ${code} ตรวจเลข Ticket อีกครั้ง`)
  return row
}

const requireOnsite = (ticket: { code: string; requiresOnsite: boolean }) => {
  if (!ticket.requiresOnsite) {
    throw unprocessable(
      'ONSITE_NOT_REQUIRED',
      `ส่งช่างไม่ได้ Ticket ${ticket.code} ไม่ได้ระบุว่าต้องไปหน้างาน แก้ไขที่ Ticket ก่อนถ้าต้องส่งช่าง`
    )
  }
}

/** เวลาที่เหลือของขั้นถึงหน้างาน (นาที) ติดลบได้เมื่อเกินแล้ว */
export const onsiteRemainingMinutes = (reportedAt: string, tier: ContractTier, now: Date) =>
  Math.round(ONSITE_TARGET_MINUTES[tier] - (now.getTime() - new Date(reportedAt).getTime()) / 60000)

/** รายชื่อช่างที่แนะนำให้ส่งไปหน้างานของ Ticket (AC-1 ถึง AC-4) */
export const getEngineerSuggestions = async (db: Db, code: string, now: Date) => {
  const { ticket, contract } = await findTicket(db, code)
  requireOnsite(ticket)
  const [site] = ticket.siteId
    ? await db.select().from(sites).where(eq(sites.id, ticket.siteId))
    : []
  if (!site) {
    throw unprocessable(
      'SITE_NOT_SET',
      `แนะนำช่างไม่ได้ Ticket ${ticket.code} ยังไม่ได้ระบุหน้างาน เลือกหน้างานก่อน`
    )
  }

  const remaining = onsiteRemainingMinutes(ticket.reportedAt, contract.tier, now)
  const rows = await db
    .select({ engineer: engineers, currentSite: sites })
    .from(engineers)
    .leftJoin(sites, eq(engineers.currentSiteId, sites.id))
    .where(ne(engineers.status, 'off'))

  const items = rows.map(({ engineer, currentSite }) => {
    // AC-3: ช่างที่กำลังเดินทางหรืออยู่ที่หน้างานของลูกค้ารายเดียวกัน เริ่มจากหน้างานนั้น
    const sameCustomer =
      ON_THE_MOVE.includes(engineer.status) && currentSite?.customerId === ticket.customerId
    const from = sameCustomer && currentSite ? currentSite : engineer
    const distanceKm = haversineKm(from, site)
    const eta = etaMinutes(distanceKm, engineer.status)
    const fitsSla = eta <= remaining
    return {
      engineer: {
        id: engineer.id,
        name: engineer.name,
        initials: engineer.initials,
        team: engineer.team,
        status: engineer.status
      },
      distanceKm: Math.round(distanceKm * 1000) / 1000,
      etaMinutes: eta,
      sameCustomer,
      fitsSla,
      lateByMinutes: fitsSla ? 0 : eta - remaining
    }
  })

  // ลูกค้าเดียวกันที่ทัน SLA ขึ้นก่อน แล้วเรียงตาม ETA และชื่อ
  items.sort((a, b) => {
    const priorityA = a.sameCustomer && a.fitsSla ? 0 : 1
    const priorityB = b.sameCustomer && b.fitsSla ? 0 : 1
    if (priorityA !== priorityB) return priorityA - priorityB
    if (a.etaMinutes !== b.etaMinutes) return a.etaMinutes - b.etaMinutes
    return a.engineer.name.localeCompare(b.engineer.name, 'th')
  })

  return {
    ticket: { code: ticket.code, siteId: site.id, onsiteRemainingMinutes: remaining },
    items
  }
}

/** ส่งช่างไปหน้างาน (AC-5) ตรวจทุกเงื่อนไขก่อนเขียนข้อมูล */
export const createDispatch = async (
  db: Db,
  code: string,
  input: CreateDispatchInput,
  now: Date
) => {
  const { ticket } = await findTicket(db, code)
  requireOnsite(ticket)

  const [engineer] = await db.select().from(engineers).where(eq(engineers.id, input.engineerId))
  if (!engineer) {
    throw unprocessable(
      'ENGINEER_NOT_FOUND',
      `ส่งช่างไม่ได้ ไม่พบช่างรหัส ${input.engineerId} เลือกช่างจากรายการอีกครั้ง`
    )
  }
  if (engineer.status === 'off') {
    throw unprocessable('ENGINEER_OFF_DUTY', `ส่งช่างไม่ได้ ${engineer.name} ไม่ได้เข้างานวันนี้ เลือกช่างคนอื่น`)
  }

  const [active] = await db
    .select({ id: dispatches.id })
    .from(dispatches)
    .where(and(eq(dispatches.ticketId, ticket.id), ne(dispatches.status, 'done')))
  if (active) {
    throw conflict(
      'DISPATCH_ALREADY_ACTIVE',
      `ส่งช่างไม่ได้ Ticket ${ticket.code} มีการส่งช่างที่ยังไม่เสร็จอยู่ ปิดงานเดิมให้เสร็จก่อนส่งช่างใหม่`
    )
  }

  const timestamp = now.toISOString()
  const [dispatch] = await db
    .insert(dispatches)
    .values({
      ticketId: ticket.id,
      engineerId: engineer.id,
      status: 'assigned',
      createdAt: timestamp,
      updatedAt: timestamp
    })
    .returning()
  if (!dispatch) throw new Error('บันทึกการส่งช่างไม่สำเร็จ')

  await db.update(tickets).set({ engineerId: engineer.id }).where(eq(tickets.id, ticket.id))
  await db.insert(ticketEvents).values({
    ticketId: ticket.id,
    kind: 'system',
    author: 'ระบบ',
    body: `ส่ง${firstName(engineer.name)}ไปหน้างาน`,
    createdAt: timestamp
  })

  return {
    ...dispatch,
    engineer: { id: engineer.id, name: engineer.name, initials: engineer.initials }
  }
}

/** เปลี่ยนสถานะการส่งช่างตามลำดับเท่านั้น (AC-6) */
export const updateDispatchStatus = async (
  db: Db,
  id: number,
  status: DispatchStatus,
  now: Date
) => {
  const [row] = await db
    .select({ dispatch: dispatches, engineer: engineers })
    .from(dispatches)
    .innerJoin(engineers, eq(dispatches.engineerId, engineers.id))
    .where(eq(dispatches.id, id))
  if (!row) throw notFound(`ไม่พบการส่งช่างรหัส ${id} ตรวจรหัสอีกครั้ง`)

  const { dispatch, engineer } = row
  if (status === 'assigned' || NEXT_STATUS[dispatch.status] !== status) {
    const next = NEXT_STATUS[dispatch.status]
    throw conflict(
      'INVALID_TRANSITION',
      next
        ? `เปลี่ยนสถานะไม่ได้ จาก ${dispatch.status} ไปได้แค่ ${next} ทำตามลำดับ assigned → en_route → onsite → done`
        : `เปลี่ยนสถานะไม่ได้ การส่งช่างนี้เสร็จแล้ว ถ้าต้องไปหน้างานอีกให้ส่งช่างใหม่`
    )
  }

  const timestamp = now.toISOString()
  const [updated] = await db
    .update(dispatches)
    .set({ status, updatedAt: timestamp })
    .where(eq(dispatches.id, id))
    .returning()
  if (status === 'onsite') {
    // SLA ถึงหน้างานนับจากช่างคนแรกที่ไปถึง ไม่เขียนทับเมื่อส่งช่างรอบถัดไป
    await db
      .update(tickets)
      .set({ onsiteAt: timestamp })
      .where(and(eq(tickets.id, dispatch.ticketId), isNull(tickets.onsiteAt)))
  }
  await db.insert(ticketEvents).values({
    ticketId: dispatch.ticketId,
    kind: 'system',
    author: 'ระบบ',
    body: STATUS_EVENT[status](engineer.name),
    createdAt: timestamp
  })

  return {
    ...updated,
    engineer: { id: engineer.id, name: engineer.name, initials: engineer.initials }
  }
}
