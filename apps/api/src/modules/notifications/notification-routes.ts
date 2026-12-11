import { Hono } from 'hono'
import type { Db } from '../../db/client'
import { AppError } from '../../lib/errors'
import { parseOrThrow } from '../../lib/validate'
import { ruleIdParam, updateRuleInput } from './notification-schema'
import { listNotifications, listRules, updateRule } from './notification-service'

export const notificationRuleRoutes = (db: Db) =>
  new Hono()
    .get('/', async (c) => c.json({ items: await listRules(db) }))
    .patch('/:id', async (c) => {
      const { id } = parseOrThrow(ruleIdParam, c.req.param())
      const body: unknown = await c.req.json().catch(() => {
        throw new AppError(400, 'INVALID_JSON', 'อ่านข้อมูลไม่ได้ ตรวจว่าส่ง JSON ที่ถูกต้อง')
      })
      const input = parseOrThrow(updateRuleInput, body)
      return c.json(await updateRule(db, id, input))
    })

export const notificationRoutes = (db: Db) =>
  new Hono().get('/', async (c) => c.json(await listNotifications(db)))
