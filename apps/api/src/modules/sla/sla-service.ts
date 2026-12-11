import { eq } from 'drizzle-orm'
import type { Db } from '../../db/client'
import {
  contracts,
  customers,
  engineers,
  notificationRules,
  notifications,
  tickets,
  type NotificationRuleKind
} from '../../db/schema'
import { toTicketRow, type TicketJoinRow } from '../tickets/format-ticket'
import { sortByNextSla } from '../tickets/ticket-sort'
import {
  loadSlaContext,
  slaOf,
  toSlaSummary,
  type SlaContext,
  type SlaSummary
} from './sla-context'
import type { SlaResult } from './sla-engine'
import { formatDuration } from './sla-format'
import type { SlaQuery } from './sla-schema'

const MINUTE_MS = 60_000
const WINDOW_30_DAYS_MS = 30 * 24 * 60 * MINUTE_MS
/** เป้าหมายอัตราทำได้ตาม SLA (Mockup "เป้าหมาย 95%") */
export const COMPLIANCE_TARGET_PERCENT = 95
/** "จะเกินภายใน 1 ชม." */
const SOON_MINUTES = 60
/** กฎ "P1 ของสัญญา Premium ยังไม่มีช่างเกิน 10 นาที" */
const P1_UNASSIGNED_MINUTES = 10

type Evaluated = { row: TicketJoinRow; sla: SlaResult; summary: SlaSummary }

const ticketRows = (db: Db, filter: SlaQuery) =>
  db
    .select({ ticket: tickets, customer: customers, contract: contracts, engineer: engineers })
    .from(tickets)
    .innerJoin(customers, eq(tickets.customerId, customers.id))
    .innerJoin(contracts, eq(tickets.contractId, contracts.id))
    .leftJoin(engineers, eq(tickets.engineerId, engineers.id))
    .where(filter.tier ? eq(contracts.tier, filter.tier) : undefined)

const evaluate = async (db: Db, now: Date, filter: SlaQuery) => {
  const rows = await ticketRows(db, filter)
  const context = await loadSlaContext(
    db,
    rows.map((row) => row.ticket.id)
  )
  const items: Evaluated[] = rows.map((row) => {
    const sla = slaOf(row.ticket, row.contract.tier, context, now)
    return { row, sla, summary: toSlaSummary(sla) }
  })
  return { items, context }
}

const isOpen = (e: Evaluated) => e.row.ticket.status !== 'resolved'
const withinDays = (iso: string | null, now: Date) =>
  iso !== null && now.getTime() - Date.parse(iso) <= WINDOW_30_DAYS_MS
const missedAnyStep = (e: Evaluated) => e.sla.steps.some((step) => step.metTarget === false)
const maxOf = (values: number[]) => values.reduce((max, v) => Math.max(max, v), 0)

const pausedForMinutes = (e: Evaluated, context: SlaContext, now: Date) => {
  const open = context.pausesByTicket.get(e.row.ticket.id)?.find((p) => p.endedAt === null)
  return open ? Math.round((now.getTime() - Date.parse(open.startedAt)) / MINUTE_MS) : 0
}

/** แถวสรุป 4 ช่อง และเกิน SLA แยกตามลูกค้า 30 วัน ของหน้า SLA วันนี้ */
export const getSlaSummary = async (db: Db, now: Date, filter: SlaQuery) => {
  const { items, context } = await evaluate(db, now, filter)
  const open = items.filter(isOpen)

  const breach = open.filter((e) => e.summary.state === 'breach')
  // วัดจากเวลาครบกำหนดจริง ไม่ใช่นาทีทำการ (Standard ที่เหลือ 45 นาทีทำการตอน 17:00 ครบกำหนดพรุ่งนี้)
  const soon = open.filter(
    (e) =>
      (e.summary.state === 'ok' || e.summary.state === 'risk') &&
      e.summary.dueAt !== null &&
      Date.parse(e.summary.dueAt) - now.getTime() <= SOON_MINUTES * MINUTE_MS
  )
  const paused = open.filter((e) => e.summary.state === 'paused')

  // อัตราทำได้ตาม SLA = Ticket ที่ปิดใน 30 วันและผ่านทุกขั้น / Ticket ที่ปิดใน 30 วัน
  const resolved = items.filter(
    (e) => e.row.ticket.status === 'resolved' && withinDays(e.row.ticket.resolvedAt, now)
  )
  const met = resolved.filter((e) => !missedAnyStep(e)).length

  // เกิน SLA แยกตามลูกค้า: Ticket ที่รับแจ้งใน 30 วันและมีขั้นที่ไม่ทัน หรือกำลังเกินอยู่
  const byCustomer = new Map<string, { customerId: string; name: string; count: number }>()
  for (const e of items) {
    if (!withinDays(e.row.ticket.reportedAt, now)) continue
    if (!missedAnyStep(e) && e.summary.state !== 'breach') continue
    const entry = byCustomer.get(e.row.customer.id) ?? {
      customerId: e.row.customer.id,
      name: e.row.customer.name,
      count: 0
    }
    entry.count += 1
    byCustomer.set(e.row.customer.id, entry)
  }

  return {
    compliance30d: {
      percent: resolved.length === 0 ? 100 : Math.round((met / resolved.length) * 100),
      met,
      total: resolved.length,
      target: COMPLIANCE_TARGET_PERCENT
    },
    breachNow: {
      count: breach.length,
      longestMinutes: maxOf(breach.map((e) => -e.summary.remainingMinutes))
    },
    breachWithinHour: {
      count: soon.length,
      unassigned: soon.filter((e) => !e.row.ticket.engineerId).length
    },
    paused: {
      count: paused.length,
      longestMinutes: maxOf(paused.map((e) => pausedForMinutes(e, context, now)))
    },
    breachByCustomer30d: [...byCustomer.values()].sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name, 'th')
    )
  }
}

/** "ต้องจัดการก่อน": Ticket ที่เกินและใกล้เกิน เรียงแบบเดียวกับคิวงาน */
export const getSlaAttention = async (db: Db, now: Date, filter: SlaQuery) => {
  const rows = await ticketRows(db, filter)
  const context = await loadSlaContext(
    db,
    rows.map((row) => row.ticket.id)
  )
  const items = rows
    .filter((row) => row.ticket.status !== 'resolved')
    .map((row) => toTicketRow(row, now, context))
    .filter((row) => row.sla.state === 'breach' || row.sla.state === 'risk')
  return sortByNextSla(items)
}

type NewNotification = typeof notifications.$inferInsert

const notificationFor = (
  kind: NotificationRuleKind,
  e: Evaluated,
  now: Date
): Omit<NewNotification, 'ruleId' | 'createdAt'> | null => {
  const { ticket, contract } = e.row
  const { stage, state, label } = e.summary
  switch (kind) {
    case 'risk':
    case 'breach':
      return stage && state === kind
        ? { ticketId: ticket.id, stage, state, message: `${ticket.code} ${label}` }
        : null
    case 'premium_p1_unassigned': {
      const waited = Math.floor((now.getTime() - Date.parse(ticket.reportedAt)) / MINUTE_MS)
      return contract.tier === 'premium' &&
        ticket.priority === 1 &&
        !ticket.engineerId &&
        waited >= P1_UNASSIGNED_MINUTES
        ? {
            ticketId: ticket.id,
            stage: 'assign',
            state: 'unassigned',
            message: `${ticket.code} P1 Premium ยังไม่มีช่าง ${formatDuration(waited)}`
          }
        : null
    }
    // eta_late อยู่นอกขอบเขตรอบนี้ (docs/plans/day3-sla-alerts.md) แสดงกฎได้แต่ยังไม่สร้างการแจ้งเตือน
    case 'eta_late':
      return null
  }
}

/**
 * ตรวจ SLA ของทุก Ticket ที่ยังไม่ปิด แล้วบันทึกการแจ้งเตือนตามกฎที่เปิดอยู่
 * ครั้งเดียวต่อกฎ ต่อ Ticket ต่อขั้น ต่อสถานะ (unique index + onConflictDoNothing) เรียกซ้ำได้ไม่แจ้งซ้ำ
 */
export const runSlaCheck = async (db: Db, now: Date) => {
  const { items } = await evaluate(db, now, {})
  const open = items.filter(isOpen)
  const rules = await db.select().from(notificationRules).where(eq(notificationRules.enabled, true))

  const candidates: NewNotification[] = rules.flatMap((rule) =>
    open.flatMap((e) => {
      const n = notificationFor(rule.kind, e, now)
      return n ? [{ ...n, ruleId: rule.id, createdAt: now.toISOString() }] : []
    })
  )

  const created =
    candidates.length === 0
      ? []
      : await db
          .insert(notifications)
          .values(candidates)
          .onConflictDoNothing()
          .returning({ id: notifications.id })

  return { checked: open.length, created: created.length }
}
