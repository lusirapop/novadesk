const THAI_OFFSET_MS = 7 * 60 * 60 * 1000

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

/** วันที่ตามเวลาประเทศไทย (UTC+7) ในรูปแบบ YYYY-MM-DD */
export const toThaiDateString = (date: Date): string =>
  new Date(date.getTime() + THAI_OFFSET_MS).toISOString().slice(0, 10)

/** แปลง YYYY-MM-DD เป็นวันที่แบบไทย เช่น 2026-09-30 → 30 ก.ย. 2569 */
export const formatThaiDate = (isoDate: string): string => {
  const [year, month, day] = isoDate.split('-').map(Number)
  if (!year || !month || !day) return isoDate
  return `${day} ${THAI_MONTHS[month - 1]} ${year + 543}`
}
