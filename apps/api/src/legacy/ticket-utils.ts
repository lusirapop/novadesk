// ย้ายไป src/modules/tickets/format-ticket.ts แล้ว (มี Type ครบ)
// ไฟล์นี้เหลือแค่ re-export เพื่อให้ผู้เรียกใช้เดิมยังทำงานได้ ย้าย import ไปที่โมดูลใหม่ใน PR ถัดไป
// ห้ามเพิ่มโค้ดใหม่ในไฟล์นี้

export {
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
} from '../modules/tickets/format-ticket'
