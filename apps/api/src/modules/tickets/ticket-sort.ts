type SortableRow = { code: string; sla: { state: string; remainingMinutes: number } }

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
    if (a.sla.remainingMinutes !== b.sla.remainingMinutes) {
      return a.sla.remainingMinutes - b.sla.remainingMinutes
    }
    return codeNumber(a.code) - codeNumber(b.code)
  })
