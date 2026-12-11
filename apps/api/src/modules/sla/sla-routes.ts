import { Hono } from 'hono'
import type { Db } from '../../db/client'
import { parseOrThrow } from '../../lib/validate'
import { slaQuery } from './sla-schema'
import { getSlaAttention, getSlaSummary, runSlaCheck } from './sla-service'

export const slaRoutes = (db: Db, now: () => Date) =>
  new Hono()
    .get('/summary', async (c) => {
      const filter = parseOrThrow(slaQuery, c.req.query())
      return c.json(await getSlaSummary(db, now(), filter))
    })
    .get('/attention', async (c) => {
      const filter = parseOrThrow(slaQuery, c.req.query())
      const items = await getSlaAttention(db, now(), filter)
      return c.json({ items, total: items.length })
    })
    .post('/check', async (c) => c.json(await runSlaCheck(db, now())))
