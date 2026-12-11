/**
 * @deprecated ใช้ SLA Engine ใน `src/modules/sla/` แทน
 * - `calcSla` → `calcSlaSummary` หรือ `slaOf` + `toSlaSummary` (ส่ง SlaContext ที่โหลดวันหยุดและช่วงหยุดนับ)
 * - `formatMinutes` → `formatDuration`
 *
 * ไฟล์นี้เหลือแค่ re-export เพื่อให้ผู้เรียกเดิมและ Characterization Test ยังทำงาน ห้ามเพิ่มโค้ดใหม่
 */
export { calcSlaSummary as calcSla } from '../modules/sla/sla-context'
export { formatDuration as formatMinutes } from '../modules/sla/sla-format'
