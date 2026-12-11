const THAI_MONTHS = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.'
] as const

/** แปลง YYYY-MM-DD เป็นวันที่แบบไทย เช่น 2026-09-30 → 30 ก.ย. 2569 */
export const formatThaiDate = (isoDate: string) => {
  const [year, month, day] = isoDate.split('-').map(Number)
  if (!year || !month || !day) return isoDate
  return `${day} ${THAI_MONTHS[month - 1]} ${year + 543}`
}

export const TIER_LABELS = { premium: 'Premium', standard: 'Standard', basic: 'Basic' } as const
