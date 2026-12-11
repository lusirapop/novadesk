// เวลาทำการของประเทศไทย จ.-ศ. 08:30-17:30 ไม่นับเสาร์ อาทิตย์ และวันหยุดในตาราง holidays
// ประเทศไทยใช้ UTC+7 คงที่ (ไม่มี Daylight Saving) จึงเลื่อนเวลา 7 ชั่วโมงแล้วอ่านค่าด้วย getUTC* ได้ตรงทุกเครื่อง

const MINUTE_MS = 60_000
const DAY_MS = 24 * 60 * MINUTE_MS
const BANGKOK_OFFSET_MS = 7 * 60 * MINUTE_MS
const OPEN_MINUTE = 8 * 60 + 30
const CLOSE_MINUTE = 17 * 60 + 30

/** วันหยุดเป็นวันที่ตามปฏิทินไทยรูปแบบ YYYY-MM-DD */
export type HolidaySet = ReadonlySet<string>

export const toHolidaySet = (dates: Iterable<string>): HolidaySet => new Set(dates)

// เวลาท้องถิ่น (ms) ใช้ภายในไฟล์นี้เท่านั้น
const toLocal = (utcMs: number) => utcMs + BANGKOK_OFFSET_MS
const toUtc = (localMs: number) => localMs - BANGKOK_OFFSET_MS
const startOfDay = (localMs: number) => Math.floor(localMs / DAY_MS) * DAY_MS
const dateKey = (localMs: number) => new Date(localMs).toISOString().slice(0, 10)

const isBusinessDay = (dayStartLocal: number, holidays: HolidaySet) => {
  const weekday = new Date(dayStartLocal).getUTCDay()
  return weekday !== 0 && weekday !== 6 && !holidays.has(dateKey(dayStartLocal))
}

/** ช่วงเวลาทำการของวันนั้น (เวลาท้องถิ่น) หรือ null ถ้าเป็นวันหยุด */
const businessWindow = (dayStartLocal: number, holidays: HolidaySet) =>
  isBusinessDay(dayStartLocal, holidays)
    ? {
        open: dayStartLocal + OPEN_MINUTE * MINUTE_MS,
        close: dayStartLocal + CLOSE_MINUTE * MINUTE_MS
      }
    : null

/**
 * เวลาที่ครบ `minutes` นาทีทำการนับจาก `startMs`
 * เริ่มนอกเวลาทำการจะเริ่มนับที่เวลาเปิดทำการถัดไป ถ้าครบพอดีตอนปิดทำการคืนเวลา 17:30 ของวันนั้น
 */
export const addBusinessMinutes = (startMs: number, minutes: number, holidays: HolidaySet) => {
  let cursor = toLocal(startMs)
  let remainingMs = minutes * MINUTE_MS
  for (;;) {
    const day = startOfDay(cursor)
    const window = businessWindow(day, holidays)
    if (window && cursor < window.close) {
      const from = Math.max(cursor, window.open)
      const available = window.close - from
      if (remainingMs <= available) return toUtc(from + remainingMs)
      remainingMs -= available
    }
    cursor = day + DAY_MS
  }
}

/** จำนวนนาทีทำการในช่วง [fromMs, toMs) (ติดลบไม่ได้) */
export const businessMinutesBetween = (fromMs: number, toMs: number, holidays: HolidaySet) => {
  if (toMs <= fromMs) return 0
  const from = toLocal(fromMs)
  const to = toLocal(toMs)
  let total = 0
  for (let day = startOfDay(from); day < to; day += DAY_MS) {
    const window = businessWindow(day, holidays)
    if (!window) continue
    const overlap = Math.min(to, window.close) - Math.max(from, window.open)
    if (overlap > 0) total += overlap
  }
  return total / MINUTE_MS
}
