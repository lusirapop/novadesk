import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../app'
import type { Db } from '../../db/client'
import { tickets } from '../../db/schema'
import { seedReference } from '../../db/seed'
import { createTestDb, TEST_NOW } from '../../db/test-utils'
import { nextTicketCode } from './ticket-code'

// Issue #1: หลังนำเข้า Ticket เก่า ND-1 ถึง ND-1000 การรับแจ้งเหตุใหม่ล้มเหลวด้วย
// UNIQUE constraint failed: tickets.code
const importLegacyTickets = async (db: Db, count: number) => {
  const rows = Array.from({ length: count }, (_, index) => ({
    code: `ND-${index + 1}`,
    customerId: 'cus-vejthara',
    contractId: 'ma-2569-014',
    title: `Ticket นำเข้า ${index + 1}`,
    priority: 3,
    status: 'resolved' as const,
    reportedAt: TEST_NOW.toISOString()
  }))
  for (let start = 0; start < rows.length; start += 100) {
    await db.insert(tickets).values(rows.slice(start, start + 100))
  }
}

describe('nextTicketCode หลังมี Ticket เกิน 999 รายการ (Issue #1)', () => {
  let db: Db

  beforeEach(async () => {
    db = createTestDb()
    await seedReference(db)
    await importLegacyTickets(db, 1000)
  })

  it('มี ND-1 ถึง ND-1000 แล้ว เลขถัดไปต้องเป็น ND-1001', async () => {
    expect(await nextTicketCode(db)).toBe('ND-1001')
  })

  it('รับแจ้งเหตุใหม่ได้ 201 และได้เลข ND-1001 ไม่ชนกับเลขเดิม', async () => {
    const app = createApp({ db, now: () => TEST_NOW })
    const res = await app.request('/api/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerId: 'cus-vejthara',
        contractId: 'ma-2569-014',
        title: 'Wi-Fi ห้องฉุกเฉินใช้งานไม่ได้',
        priority: 1,
        channel: 'phone',
        requiresOnsite: true
      })
    })

    expect(res.status).toBe(201)
    expect((await res.json()).code).toBe('ND-1001')
  })
})
