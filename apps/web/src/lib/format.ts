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

const BANGKOK = 'Asia/Bangkok'
const timeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: BANGKOK,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
})
const dateKeyFormat = new Intl.DateTimeFormat('en-CA', { timeZone: BANGKOK })

/** เวลา HH:MM ตามเวลาประเทศไทย */
export const formatTime = (iso: string) => timeFormat.format(new Date(iso))

/** วันที่ YYYY-MM-DD ตามเวลาประเทศไทย */
export const bangkokDateKey = (iso: string | Date) => dateKeyFormat.format(new Date(iso))

/** "12:45" ถ้าเป็นวันเดียวกับ reference ไม่เช่นนั้น "4 ธ.ค. 2569 12:45" */
export const formatDateTime = (iso: string, reference: Date) => {
  const key = bangkokDateKey(iso)
  const time = formatTime(iso)
  return key === bangkokDateKey(reference) ? time : `${formatThaiDate(key)} ${time}`
}

/** ระยะเวลาไม่เกิน 2 หน่วย เช่น "25 นาที", "1 ชม. 15 นาที", "2 วัน 3 ชม." (design.md หัวข้อ 5) */
export const formatDuration = (minutes: number) => {
  const total = Math.abs(Math.round(minutes))
  const days = Math.floor(total / 1440)
  const hours = Math.floor((total % 1440) / 60)
  const mins = total % 60
  const parts = [
    days ? `${days} วัน` : '',
    hours ? `${hours} ชม.` : '',
    mins && !days ? `${mins} นาที` : ''
  ].filter(Boolean)
  return parts.length ? parts.join(' ') : '0 นาที'
}

// สระหน้าไม่ใช่อักษรตัวแรกของชื่อ เช่น "เวช" ใช้ "ว"
const LEADING_VOWELS = /^[เแโใไ]/

/** อักษรย่อ 2 ตัวจากชื่อและนามสกุล เช่น "ปิยะนุช ศรีสวัสดิ์" → "ปศ" */
export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.replace(LEADING_VOWELS, '').charAt(0))
    .join('')

/** ชื่อต้น ใช้ในปุ่มและ Toast เช่น "ส่งวิชัยไปหน้างาน" */
export const firstNameOf = (name: string) => name.split(/\s+/)[0] ?? name

export const TEAM_LABELS = {
  network: 'Network & Security',
  server: 'Server & Storage',
  onsite: 'Onsite Support'
} as const

export const PRIORITY_WORDS = { 1: 'วิกฤต', 2: 'สูง', 3: 'ปานกลาง', 4: 'คำขอบริการ' } as const

export const CHANNEL_LABELS = {
  phone: 'โทรศัพท์',
  email: 'อีเมล',
  line: 'LINE',
  portal: 'Portal'
} as const

export const SERVICE_HOURS = {
  premium: '24 ชม. ทุกวัน',
  standard: 'จ.-ศ. 08:30-17:30',
  basic: 'จ.-ศ. 08:30-17:30'
} as const
