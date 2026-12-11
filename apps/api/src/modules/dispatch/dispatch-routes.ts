import { Hono } from 'hono'
import type { Db } from '../../db/client'
import { AppError } from '../../lib/errors'
import { parseOrThrow } from '../../lib/validate'
import { ticketCodeParam } from '../tickets/ticket-schema'
import { createDispatchInput, dispatchIdParam, updateDispatchInput } from './dispatch-schema'
import { createDispatch, getEngineerSuggestions, updateDispatchStatus } from './dispatch-service'

const readJson = (req: { json: () => Promise<unknown> }) =>
  req.json().catch(() => {
    throw new AppError(400, 'INVALID_JSON', 'อ่านข้อมูลไม่ได้ ตรวจว่าส่ง JSON ที่ถูกต้อง')
  })

/** Route ใต้ /api/tickets/:code สำหรับแนะนำช่างและส่งช่าง */
export const ticketDispatchRoutes = (db: Db, now: () => Date) =>
  new Hono()
    .get('/:code/engineer-suggestions', async (c) => {
      const { code } = parseOrThrow(ticketCodeParam, c.req.param())
      return c.json(await getEngineerSuggestions(db, code, now()))
    })
    .post('/:code/dispatches', async (c) => {
      const { code } = parseOrThrow(ticketCodeParam, c.req.param())
      const input = parseOrThrow(createDispatchInput, await readJson(c.req))
      return c.json(await createDispatch(db, code, input, now()), 201)
    })

/** Route ใต้ /api/dispatches สำหรับเปลี่ยนสถานะการส่งช่าง */
export const dispatchRoutes = (db: Db, now: () => Date) =>
  new Hono().patch('/:id', async (c) => {
    const { id } = parseOrThrow(dispatchIdParam, c.req.param())
    const { status } = parseOrThrow(updateDispatchInput, await readJson(c.req))
    return c.json(await updateDispatchStatus(db, id, status, now()))
  })
