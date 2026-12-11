import { asc, count, desc, eq, isNull } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { NOTIFICATION_RULE_KINDS, notificationRules, notifications, tickets } from '../../db/schema'
import { AppError } from '../../lib/errors'
import type { UpdateRuleInput } from './notification-schema'

const RECENT_LIMIT = 20

/** กฎการแจ้งเตือนเรียงตาม Mockup (ลำดับเดียวกับ NOTIFICATION_RULE_KINDS) */
export const listRules = async (db: Db) => {
  const rows = await db.select().from(notificationRules).orderBy(asc(notificationRules.id))
  const rank = (kind: (typeof NOTIFICATION_RULE_KINDS)[number]) =>
    NOTIFICATION_RULE_KINDS.indexOf(kind)
  return rows.sort((a, b) => rank(a.kind) - rank(b.kind))
}

/** เปิดหรือปิดกฎทีละกฎ */
export const updateRule = async (db: Db, id: string, input: UpdateRuleInput) => {
  const [rule] = await db
    .update(notificationRules)
    .set({ enabled: input.enabled })
    .where(eq(notificationRules.id, id))
    .returning()
  if (!rule) {
    throw new AppError(404, 'RULE_NOT_FOUND', `ไม่พบกฎการแจ้งเตือน ${id} โหลดหน้าใหม่แล้วลองอีกครั้ง`)
  }
  return rule
}

/** การแจ้งเตือนล่าสุดในแอป และจำนวนที่ยังไม่อ่าน (ไอคอน bell) */
export const listNotifications = async (db: Db) => {
  const items = await db
    .select({
      id: notifications.id,
      ruleId: notifications.ruleId,
      ticketCode: tickets.code,
      stage: notifications.stage,
      state: notifications.state,
      message: notifications.message,
      createdAt: notifications.createdAt,
      readAt: notifications.readAt
    })
    .from(notifications)
    .innerJoin(tickets, eq(notifications.ticketId, tickets.id))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(RECENT_LIMIT)
  const [unread] = await db
    .select({ value: count() })
    .from(notifications)
    .where(isNull(notifications.readAt))
  return { items, unread: unread?.value ?? 0 }
}
