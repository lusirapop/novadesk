type SortableRow = {
  code: string
  sla: { state: string; remainingMinutes: number; dueAt?: string | null }
}

const codeNumber = (code: string) => Number(code.replace(/^ND-/, ''))

/**
 * เรียงคิวงานตามเวลาที่เหลือของ SLA ขั้นถัดไป น้อยไปมาก
 * Ticket ที่หยุดนับ (paused) อยู่ท้ายสุด ถ้าเวลาเท่ากันเรียงตามเลข Ticket แบบตัวเลข
 */
export const sortByNextSla = <T extends SortableRow>(rows: T[]): T[] =>
  [...rows].sort((a, b) => {
    const pausedA = a.sla.state === 'paused' ? 1 : 0
    const pausedB = b.sla.state === 'paused' ? 1 : 0
    if (pausedA !== pausedB) return pausedA - pausedB
    // เวลาครบกำหนดจริงก่อน เพราะ remainingMinutes ของ Standard/Basic เป็นนาทีทำการ เทียบกับ Premium ตรง ๆ ไม่ได้
    if (a.sla.dueAt && b.sla.dueAt && a.sla.dueAt !== b.sla.dueAt) {
      return Date.parse(a.sla.dueAt) - Date.parse(b.sla.dueAt)
    }
    if (a.sla.remainingMinutes !== b.sla.remainingMinutes) {
      return a.sla.remainingMinutes - b.sla.remainingMinutes
    }
    return codeNumber(a.code) - codeNumber(b.code)
  })
