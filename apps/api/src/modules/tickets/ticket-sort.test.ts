import { describe, expect, it } from 'vitest'
import { sortByNextSla } from './ticket-sort'

const row = (code: string, state: string, remainingMinutes: number) => ({
  code,
  sla: { state, remainingMinutes }
})

describe('sortByNextSla', () => {
  it('เกิน SLA ก่อน ตามด้วยใกล้เกินและปกติ หยุดนับอยู่ท้ายแม้เวลาเหลือน้อย', () => {
    const sorted = sortByNextSla([
      row('ND-1', 'ok', 300),
      row('ND-2', 'paused', -50),
      row('ND-3', 'breach', -120),
      row('ND-4', 'risk', 20)
    ])

    expect(sorted.map((r) => r.code)).toEqual(['ND-3', 'ND-4', 'ND-1', 'ND-2'])
  })

  it('เวลาเท่ากันเรียงตามเลข Ticket แบบตัวเลข', () => {
    const sorted = sortByNextSla([row('ND-1000', 'ok', 60), row('ND-999', 'ok', 60)])

    expect(sorted.map((r) => r.code)).toEqual(['ND-999', 'ND-1000'])
  })
})
