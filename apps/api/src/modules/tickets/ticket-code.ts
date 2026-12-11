import { sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { tickets } from '../../db/schema'

const PREFIX = 'ND-'

/**
 * หาเลข Ticket ถัดไปจากเลขที่มากที่สุดในระบบ เช่น ND-2044 → ND-2045
 * เทียบส่วนตัวเลขเป็น INTEGER ไม่เรียงแบบข้อความ (ND-999 ต้องน้อยกว่า ND-1000)
 */
export const nextTicketCode = async (db: Db) => {
  const [row] = await db
    .select({
      last: sql<number | null>`max(cast(substr(${tickets.code}, ${PREFIX.length + 1}) as integer))`
    })
    .from(tickets)
  const last = row?.last ?? 0
  return `${PREFIX}${Number(last) + 1}`
}
