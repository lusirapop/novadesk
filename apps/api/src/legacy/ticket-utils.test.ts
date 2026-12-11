import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { contracts, customers, engineers, tickets } from '../db/schema'
import { createTestDb, seedBasic, TEST_NOW } from '../db/test-utils'
import {
  formatThaiDate,
  formatThaiTime,
  priorityLabel,
  sortByCodeDesc,
  statusLabel,
  THAI_MONTHS,
  tierLabel,
  toCsv,
  toTicketRow,
  validateTicket
} from './ticket-utils'

// Characterization Test: บันทึกพฤติกรรมปัจจุบันของ legacy/ticket-utils.ts ก่อน Refactor
// ค่าที่คาดหวังมาจากการรันโค้ดเดิม ไม่ใช่ Requirement กรณีที่ดูเป็นบั๊กทำเครื่องหมาย // พฤติกรรมเดิม

const loadRow = async (code: string) => {
  const db = createTestDb()
  await seedBasic(db)
  const [row] = await db
    .select({ ticket: tickets, customer: customers, contract: contracts, engineer: engineers })
    .from(tickets)
    .innerJoin(customers, eq(tickets.customerId, customers.id))
    .innerJoin(contracts, eq(tickets.contractId, contracts.id))
    .leftJoin(engineers, eq(tickets.engineerId, engineers.id))
    .where(eq(tickets.code, code))
  if (!row) throw new Error(`ไม่พบ ${code} ในข้อมูลเทสต์`)
  return row
}

const csvRow = (overrides: { title?: string; customer?: string } = {}) => ({
  code: 'ND-1',
  title: overrides.title ?? 'เรื่องทดสอบ',
  customer: { name: overrides.customer ?? 'รพ.เวชธารา' },
  contract: { number: 'MA-2569-014', tier: 'premium' },
  priority: 2,
  status: 'new',
  sla: { label: 'ตอบรับ เหลือ 10 นาที' }
})

describe('THAI_MONTHS', () => {
  it('มีเดือนย่อภาษาไทย 12 เดือน เริ่ม ม.ค. จบ ธ.ค.', () => {
    expect(THAI_MONTHS).toHaveLength(12)
    expect(THAI_MONTHS[0]).toBe('ม.ค.')
    expect(THAI_MONTHS[8]).toBe('ก.ย.')
    expect(THAI_MONTHS[11]).toBe('ธ.ค.')
  })
})

describe('statusLabel', () => {
  it('แปลงทุกสถานะเป็นข้อความไทย', () => {
    expect(statusLabel('new')).toBe('ใหม่')
    expect(statusLabel('acknowledged')).toBe('ตอบรับแล้ว')
    expect(statusLabel('in_progress')).toBe('กำลังแก้ไข')
    expect(statusLabel('en_route')).toBe('ช่างกำลังเดินทาง')
    expect(statusLabel('waiting_customer')).toBe('รอลูกค้า')
    expect(statusLabel('resolved')).toBe('แก้ไขแล้ว')
  })

  it('สถานะที่ไม่รู้จักคืนค่าเดิม', () => {
    expect(statusLabel('archived')).toBe('archived') // พฤติกรรมเดิม
  })
})

describe('priorityLabel', () => {
  it('แปลง P1-P4 เป็นข้อความไทย', () => {
    expect(priorityLabel(1)).toBe('P1 วิกฤต')
    expect(priorityLabel(2)).toBe('P2 สูง')
    expect(priorityLabel(3)).toBe('P3 ปานกลาง')
    expect(priorityLabel(4)).toBe('P4 คำขอบริการ')
  })

  it('ระดับนอกช่วงคืน P ตามด้วยตัวเลข', () => {
    expect(priorityLabel(5)).toBe('P5') // พฤติกรรมเดิม
    expect(priorityLabel(0)).toBe('P0') // พฤติกรรมเดิม
  })
})

describe('tierLabel', () => {
  it('แปลงระดับสัญญาเป็นชื่อแสดงผล', () => {
    expect(tierLabel('premium')).toBe('Premium')
    expect(tierLabel('standard')).toBe('Standard')
    expect(tierLabel('basic')).toBe('Basic')
  })

  it('ระดับที่ไม่รู้จักคืนค่าเดิม', () => {
    expect(tierLabel('gold')).toBe('gold') // พฤติกรรมเดิม
  })
})

describe('formatThaiDate', () => {
  it('วันที่ YYYY-MM-DD แสดงเป็นวันที่ไทยแบบพุทธศักราช', () => {
    expect(formatThaiDate('2026-09-30')).toBe('30 ก.ย. 2569')
    expect(formatThaiDate('2027-01-05')).toBe('5 ม.ค. 2570')
  })

  it('เวลา ISO แบบ UTC แปลงเป็นวันที่ตามเวลาประเทศไทย', () => {
    expect(formatThaiDate('2026-09-30T16:59:00.000Z')).toBe('30 ก.ย. 2569')
    expect(formatThaiDate('2026-09-30T17:30:00.000Z')).toBe('1 ต.ค. 2569')
  })

  it('ไม่มีค่าคืนข้อความว่าง', () => {
    expect(formatThaiDate('')).toBe('')
    expect(formatThaiDate(null)).toBe('')
  })
})

describe('formatThaiTime', () => {
  it('แสดงเวลา HH:MM ตามเวลาประเทศไทย เติม 0 ข้างหน้า', () => {
    expect(formatThaiTime('2026-12-03T07:05:00.000Z')).toBe('14:05')
    expect(formatThaiTime('2026-12-02T17:00:00.000Z')).toBe('00:00')
  })

  it('ไม่มีค่าคืนข้อความว่าง', () => {
    expect(formatThaiTime('')).toBe('')
  })
})

describe('toTicketRow', () => {
  it('ประกอบแถวรายการ Ticket พร้อมข้อความไทย ลูกค้า สัญญา ช่าง และ SLA', async () => {
    const row = await loadRow('ND-2038')
    const result = toTicketRow(row, TEST_NOW)

    expect(result).toMatchObject({
      code: 'ND-2038',
      title: 'Storage แจ้งเตือน RAID Degraded ดิสก์ลูกที่ 3 เสีย',
      priority: 2,
      priorityLabel: 'P2 สูง',
      status: 'en_route',
      statusLabel: 'ช่างกำลังเดินทาง',
      requiresOnsite: true,
      reportedAtText: '3 ธ.ค. 2569 11:50',
      customer: { id: 'cus-vejthara', name: 'รพ.เวชธารา' },
      contract: { id: 'ma-2569-014', number: 'MA-2569-014', tier: 'premium', tierLabel: 'Premium' },
      engineer: { id: 'eng-wichai', name: 'วิชัย สายทอง', initials: 'วส' }
    })
    expect(result.sla).toMatchObject({ stage: 'onsite', state: 'breach' })
    expect(Object.keys(result)).toEqual([
      'id',
      'code',
      'title',
      'priority',
      'priorityLabel',
      'status',
      'statusLabel',
      'requiresOnsite',
      'reportedAt',
      'reportedAtText',
      'customer',
      'contract',
      'engineer',
      'sla'
    ])
  })

  it('Ticket ที่ยังไม่มีช่างได้ engineer เป็น null', async () => {
    const row = await loadRow('ND-2040')

    expect(toTicketRow(row, TEST_NOW).engineer).toBeNull()
  })
})

describe('validateTicket', () => {
  it('ไม่มีข้อมูลคืน "ไม่มีข้อมูล" อย่างเดียว', () => {
    expect(validateTicket(null)).toEqual(['ไม่มีข้อมูล'])
  })

  it('ข้อมูลว่างคืน Error ทุกช่องที่จำเป็นตามลำดับ', () => {
    expect(validateTicket({})).toEqual([
      'ต้องระบุเรื่อง',
      'ต้องระบุลูกค้า',
      'ต้องระบุสัญญา',
      'ต้องระบุระดับความสำคัญ'
    ])
  })

  it('ตรวจเรื่องว่าง เรื่องยาวเกิน และระดับนอกช่วง', () => {
    const base = { customerId: 'cus-1', contractId: 'ma-1', priority: 2 }
    expect(validateTicket({ ...base, title: '   ' })).toEqual(['ต้องระบุเรื่อง'])
    expect(validateTicket({ ...base, title: 'ก'.repeat(201) })).toEqual(['เรื่องยาวเกิน 200 ตัวอักษร'])
    expect(validateTicket({ ...base, title: 'ok', priority: 0 })).toEqual([
      'ระดับความสำคัญต้องเป็น 1-4'
    ])
    expect(validateTicket({ ...base, title: 'ok', priority: 5 })).toEqual([
      'ระดับความสำคัญต้องเป็น 1-4'
    ])
    expect(validateTicket({ ...base, title: 'ok' })).toEqual([])
  })

  it('ระดับความสำคัญเป็นทศนิยมผ่านการตรวจ', () => {
    const data = { title: 'ok', customerId: 'cus-1', contractId: 'ma-1', priority: 2.5 }
    expect(validateTicket(data)).toEqual([]) // พฤติกรรมเดิม
  })
})

describe('toCsv', () => {
  it('มีหัวตาราง และ escape เครื่องหมาย " ในเรื่อง', () => {
    expect(toCsv([csvRow({ title: 'จอ "ดับ"' })])).toBe(
      'code,title,customer,contract,tier,priority,status,sla\n' +
        'ND-1,"จอ ""ดับ""",รพ.เวชธารา,MA-2569-014,premium,2,new,ตอบรับ เหลือ 10 นาที\n'
    )
  })

  it('ชื่อลูกค้าที่มีเครื่องหมาย , ไม่ถูกครอบด้วย " ทำให้คอลัมน์เลื่อน', () => {
    const line = toCsv([csvRow({ customer: 'บจ. เอ, บี' })]).split('\n')[1]
    expect(line).toBe('ND-1,"เรื่องทดสอบ",บจ. เอ, บี,MA-2569-014,premium,2,new,ตอบรับ เหลือ 10 นาที') // พฤติกรรมเดิม
  })

  it('ไม่มีแถวคืนเฉพาะหัวตาราง', () => {
    expect(toCsv([])).toBe('code,title,customer,contract,tier,priority,status,sla\n')
  })
})

describe('sortByCodeDesc', () => {
  it('เรียงเลข Ticket จากมากไปน้อยแบบข้อความ', () => {
    const rows = [{ code: 'ND-2040' }, { code: 'ND-2044' }, { code: 'ND-2038' }]
    expect(sortByCodeDesc(rows).map((r) => r.code)).toEqual(['ND-2044', 'ND-2040', 'ND-2038'])
  })

  it('ND-999 ถูกเรียงก่อน ND-1000 เพราะเทียบเป็นข้อความ', () => {
    const rows = [{ code: 'ND-1000' }, { code: 'ND-999' }]
    expect(sortByCodeDesc(rows).map((r) => r.code)).toEqual(['ND-999', 'ND-1000']) // พฤติกรรมเดิม
  })

  it('เรียงทับ Array เดิมและคืน Array เดียวกัน', () => {
    const rows = [{ code: 'ND-1' }, { code: 'ND-2' }]
    const result = sortByCodeDesc(rows)
    expect(result).toBe(rows) // พฤติกรรมเดิม
    expect(rows.map((r) => r.code)).toEqual(['ND-2', 'ND-1'])
  })
})
