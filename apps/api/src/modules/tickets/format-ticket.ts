import type { Contract, Customer, Engineer, Ticket } from '../../db/schema'
import { calcSlaSummary, EMPTY_SLA_CONTEXT, type SlaContext } from '../sla/sla-context'

// ตัวช่วยแปลงข้อมูล Ticket เป็นข้อความสำหรับแสดงผล (ย้ายมาจาก legacy/ticket-utils.ts พร้อม Type)
// พฤติกรรมต้องเหมือนเดิมทุกกรณี ดู Characterization Test ใน legacy/ticket-utils.test.ts

const THAI_OFFSET_MS = 7 * 60 * 60 * 1000

export const THAI_MONTHS: readonly string[] = [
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
]

const STATUS_LABELS: Record<string, string> = {
  new: 'ใหม่',
  acknowledged: 'ตอบรับแล้ว',
  in_progress: 'กำลังแก้ไข',
  en_route: 'ช่างกำลังเดินทาง',
  waiting_customer: 'รอลูกค้า',
  resolved: 'แก้ไขแล้ว'
}

const PRIORITY_LABELS: Record<number, string> = {
  1: 'P1 วิกฤต',
  2: 'P2 สูง',
  3: 'P3 ปานกลาง',
  4: 'P4 คำขอบริการ'
}

const TIER_LABELS: Record<string, string> = {
  premium: 'Premium',
  standard: 'Standard',
  basic: 'Basic'
}

/** สถานะ Ticket เป็นข้อความไทย ถ้าไม่รู้จักคืนค่าเดิม */
export const statusLabel = (status: string): string => STATUS_LABELS[status] ?? status

/** ระดับความสำคัญเป็นข้อความไทย นอกช่วง 1-4 คืน "P" ตามด้วยตัวเลข */
export const priorityLabel = (priority: number): string =>
  PRIORITY_LABELS[priority] ?? `P${priority}`

/** ระดับสัญญาเป็นชื่อแสดงผล ถ้าไม่รู้จักคืนค่าเดิม */
export const tierLabel = (tier: string): string => TIER_LABELS[tier] ?? tier

type DateInput = string | Date | null | undefined

const isDateOnly = (value: DateInput): value is string =>
  typeof value === 'string' && value.length === 10

/** เลื่อนเวลาเป็นเวลาประเทศไทย แล้วอ่านค่าด้วย getUTC* */
const toThaiClock = (value: string | Date) => {
  const date = isDateOnly(value) ? new Date(`${value}T00:00:00+07:00`) : new Date(value)
  return new Date(date.getTime() + THAI_OFFSET_MS)
}

const pad2 = (value: number) => String(value).padStart(2, '0')

/** วันที่แบบไทย เช่น 30 ก.ย. 2569 รับทั้ง YYYY-MM-DD และเวลา ISO (แปลงเป็นเวลาประเทศไทย) */
export const formatThaiDate = (value: DateInput): string => {
  if (!value) return ''
  const th = toThaiClock(value)
  return `${th.getUTCDate()} ${THAI_MONTHS[th.getUTCMonth()]} ${th.getUTCFullYear() + 543}`
}

/** เวลาแบบไทย เช่น 12:45 */
export const formatThaiTime = (value: DateInput): string => {
  if (!value) return ''
  const th = new Date(new Date(value).getTime() + THAI_OFFSET_MS)
  return `${pad2(th.getUTCHours())}:${pad2(th.getUTCMinutes())}`
}

/** แถวที่ได้จาก Query แบบ Join ของรายการ Ticket */
export type TicketJoinRow = {
  ticket: Ticket
  customer: Customer
  contract: Contract
  engineer: Engineer | null
}

/**
 * ประกอบแถวของรายการ Ticket ให้หน้าเว็บ
 * ส่ง context ที่โหลดด้วย loadSlaContext เพื่อให้ SLA นับวันหยุดและช่วงหยุดนับถูกต้อง
 */
export const toTicketRow = (
  row: TicketJoinRow,
  now: Date = new Date(),
  context: SlaContext = EMPTY_SLA_CONTEXT
) => {
  const { ticket, customer, contract, engineer } = row
  return {
    id: ticket.id,
    code: ticket.code,
    title: ticket.title,
    priority: ticket.priority,
    priorityLabel: priorityLabel(ticket.priority),
    status: ticket.status,
    statusLabel: statusLabel(ticket.status),
    requiresOnsite: Boolean(ticket.requiresOnsite),
    reportedAt: ticket.reportedAt,
    reportedAtText: `${formatThaiDate(ticket.reportedAt)} ${formatThaiTime(ticket.reportedAt)}`,
    customer: { id: customer.id, name: customer.name },
    contract: {
      id: contract.id,
      number: contract.number,
      tier: contract.tier,
      tierLabel: tierLabel(contract.tier)
    },
    engineer: engineer?.id
      ? { id: engineer.id, name: engineer.name, initials: engineer.initials }
      : null,
    sla: calcSlaSummary(ticket, contract.tier, now, context)
  }
}

export type TicketRow = ReturnType<typeof toTicketRow>

/** ข้อมูล Ticket ที่ยังไม่ผ่านการตรวจ (รูปแบบเดิมก่อนใช้ Zod) */
export type TicketDraft = {
  title?: string
  customerId?: string
  contractId?: string
  priority?: number | null
}

/** ตรวจข้อมูลแบบเดิม (ก่อนใช้ Zod) คืนรายการข้อความ Error */
export const validateTicket = (data: TicketDraft | null | undefined): string[] => {
  if (!data) return ['ไม่มีข้อมูล']
  const errors: string[] = []
  if (!data.title || data.title.trim() === '') errors.push('ต้องระบุเรื่อง')
  if (data.title && data.title.length > 200) errors.push('เรื่องยาวเกิน 200 ตัวอักษร')
  if (!data.customerId) errors.push('ต้องระบุลูกค้า')
  if (!data.contractId) errors.push('ต้องระบุสัญญา')
  if (data.priority === undefined || data.priority === null) {
    errors.push('ต้องระบุระดับความสำคัญ')
  } else if (data.priority < 1 || data.priority > 4) {
    errors.push('ระดับความสำคัญต้องเป็น 1-4')
  }
  return errors
}

/** แถวที่ toCsv ต้องใช้ */
export type CsvRow = {
  code: string
  title: string
  customer: { name: string }
  contract: { number: string; tier: string }
  priority: number
  status: string
  sla: { label: string }
}

const CSV_HEADER = 'code,title,customer,contract,tier,priority,status,sla\n'

/** Export รายการ Ticket เป็น CSV (ใช้โดยสคริปต์รายงานภายนอก) */
export const toCsv = (rows: CsvRow[]): string =>
  CSV_HEADER +
  rows
    .map((row) =>
      [
        row.code,
        `"${row.title.replace(/"/g, '""')}"`,
        row.customer.name,
        row.contract.number,
        row.contract.tier,
        row.priority,
        row.status,
        row.sla.label
      ].join(',')
    )
    .map((line) => `${line}\n`)
    .join('')

/** เรียงตามรหัส Ticket จากใหม่ไปเก่า (เทียบเป็นข้อความ และเรียงทับ Array เดิม) */
export const sortByCodeDesc = <T extends { code: string }>(rows: T[]): T[] =>
  rows.sort((a, b) => (a.code < b.code ? 1 : a.code > b.code ? -1 : 0))
