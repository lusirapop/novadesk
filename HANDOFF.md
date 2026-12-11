# HANDOFF

อัปเดตล่าสุด: 11 ธ.ค. 2569 17:10 | Branch: feature/sla-alerts

## เสร็จแล้ว

- แผน `docs/plans/day3-sla-alerts.md` (40 กรณีทดสอบ) และเนื้อหา Issue `docs/issues/sla.md` (AC-1 ถึง AC-11)
- SLA Engine ฟังก์ชันล้วนใน `apps/api/src/modules/sla/`: เวลาทำการ จ.-ศ. 08:30-17:30, วันหยุดจากตาราง `holidays`, หยุดนับจาก `sla_pauses` (รวมช่วงซ้อน), เกณฑ์ 25%, ข้อความ R6
- Migration `0004`: `sla_pauses`, `notification_rules`, `notifications` (unique กันแจ้งซ้ำ) + seed กฎ 4 ข้อ
- API: `GET /api/sla/summary`, `GET /api/sla/attention`, `POST /api/sla/check`, `GET/PATCH /api/notification-rules`, `GET /api/notifications`
- คิวงานและหน้ารายละเอียดใช้ Engine (เรียงตามเวลาครบกำหนด), `legacy/sla.ts` เหลือ re-export `@deprecated`
- หน้า `/sla` ตาม `03-sla-dashboard.png` + เมนู "SLA วันนี้", ภาพ `docs/screenshots/day3-sla-dashboard.png`
- `npm test` 276/276, typecheck ผ่าน, lint ของ `apps/` ผ่าน, `/code-review high` แก้ 4 ข้อแล้ว, `/security-review` ไม่พบช่องโหว่

## กำลังทำ / ค้างอยู่

- ยังไม่ได้สร้าง Issue บน GitHub และยังไม่ได้เปิด PR `feature/sla-alerts` → main
- ตัวเลือกช่าง (`dispatch-service.ts`) ยังนับเวลาถึงหน้างานแบบนาฬิกา เพราะ `dispatch.test.ts` ของ Day 2 ล็อกค่าไว้ ต้องขออนุมัติแก้เทสต์
- `tickets/sla-steps.ts` ไม่มีผู้เรียกแล้วแต่ยังอยู่พร้อมเทสต์ (ลบได้เมื่ออนุมัติ)
- ยังไม่มี API เปลี่ยนสถานะเป็น/ออกจาก "รอลูกค้า" ที่บันทึก `sla_pauses` (ช่วงหยุดมาจาก seed เท่านั้น)
- กฎ `eta_late` เปิดปิดได้แต่ยังไม่สร้างการแจ้งเตือน, ปุ่มออกรายงานยังปิดใช้, ตัวตั้งเวลาเรียก check ทุก 1 นาทียังไม่มี
- หน้า `/sla` เพิ่มจำนวนที่ยังไม่อ่านและรายการ "ล่าสุด" ในแผงการแจ้งเตือน (ไม่มีใน Mockup ต้องยืนยัน)

## ปัญหาที่พบและสิ่งที่ลองแล้ว

- Seed เดิมให้ Ticket "ช้า" ตกที่ Basic/P4 ทั้งหมด อัตรา SLA จึงเป็น 100% ย้ายไปที่ Premium ได้ 94%
- `sla_pauses` สร้างเฉพาะ `db:reset` เพราะเทสต์เดิมลบ `tickets` ทั้งตาราง (ติด Foreign Key)
- `npm run lint` ล้มที่ `.claude/hooks/session-context.mjs:43` (empty catch จาก Starter Kit มีมาตั้งแต่ PR #5)
- `db:reset` ขณะ dev รันอยู่ API ยังอ่านไฟล์เดิม ต้องหยุด dev ก่อน

## ขั้นต่อไป (เรียงตามลำดับ)

1. สร้าง Issue จาก `docs/issues/sla.md` แล้วเปิด PR พร้อม "Closes #<เลข>" และรอ CI + Claude Code Review
2. ตัดสินเรื่องตัวเลือกช่างและ `sla-steps.ts` แล้วแก้พร้อมเทสต์
3. ผู้ใช้ตรวจ Files changed แล้วกด Merge เอง
