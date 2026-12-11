import { describe, expect, it } from 'vitest'
import { formatThaiDate, toThaiDateString } from './thai-date'

describe('thai-date', () => {
  it('toThaiDateString ข้ามวันตามเวลาประเทศไทย', () => {
    expect(toThaiDateString(new Date('2026-09-30T16:59:00.000Z'))).toBe('2026-09-30')
    expect(toThaiDateString(new Date('2026-09-30T17:30:00.000Z'))).toBe('2026-10-01')
  })

  it('formatThaiDate แสดงเดือนย่อและพุทธศักราช', () => {
    expect(formatThaiDate('2026-09-30')).toBe('30 ก.ย. 2569')
    expect(formatThaiDate('2027-01-05')).toBe('5 ม.ค. 2570')
  })
})
