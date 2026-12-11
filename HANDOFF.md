# HANDOFF

อัปเดตล่าสุด: 11 ธ.ค. 2569 14:01 | Branch: feature/dispatch-engineer

## เสร็จแล้ว

- สเปก `docs/specs/dispatch.md` AC-1 ถึง AC-7 (Workshop Day 2)
- API ส่งช่าง: `GET /api/tickets/:code/engineer-suggestions`, `POST /api/tickets/:code/dispatches`, `PATCH /api/dispatches/:id` + Migration `0003` (ตาราง `dispatches`)
- `onsite_at` ไม่ถูกเขียนทับเมื่อส่งช่างรอบสอง (เทสต์ `dispatch-onsite.test.ts`)
- `GET /api/tickets/:code` มี `slaSteps` (ขั้น SLA พร้อมเวลาครบกำหนด) จาก `modules/tickets/sla-steps.ts`
- หน้า `/tickets/:code` (AC-7): ขั้น SLA `<ol aria-current="step">`, แผง SLA ขั้นถัดไป, ตัวเลือกช่าง `role="listbox"` (↑↓ Home End Enter Esc), ปุ่ม "ส่ง[ชื่อ]ไปหน้างาน", Toast, แผงลูกค้าและสัญญา
- "ส่งช่าง" และชื่อเรื่องในคิวงานลิงก์ไปหน้ารายละเอียดแล้ว
- ภาพหน้าจอ: `docs/screenshots/day2-ticket-detail.png`, `day2-dispatch-toast.png`
- `npm test` ผ่าน 202/202, typecheck และ lint ผ่าน, code-reviewer รีวิว UI และแก้ข้อ "ต้องแก้" แล้ว

## กำลังทำ / ค้างอยู่

- ยังไม่ได้ push และยังไม่ได้เปิด PR `feature/dispatch-engineer` → main (ห้าม Merge รอ Automated Review วันที่ 3)
- ส่วนของ Mockup ที่ยังไม่มี API จึงยังไม่ทำ: ปุ่ม "รวมกับ Ticket อื่น", "ปิด Ticket", ช่องตอบลูกค้า/บันทึกภายใน
- ตัวเลือกช่างบอกที่อยู่ช่างแบบทั่วไป (เช่น "กำลังทำงานอื่น") เพราะ API แนะนำช่างไม่ส่งชื่อหน้างานและเลข Ticket ที่ช่างทำอยู่
- ยังไม่มีหน้าจอเปลี่ยนสถานะ Dispatch (en_route/onsite/done) และ API ยังไม่มี GET dispatch ของ Ticket
- แผงส่งช่างซ่อนเมื่อ Ticket มีช่างแล้ว (เช่น ND-2035) ต้องตกลงกติกาว่าส่งช่างซ้ำได้เมื่อไร
- แผง "ช่างผู้รับผิดชอบ" หลังส่งช่างไม่มีใน Mockup ต้องยืนยันกับทีม
- `apps/web` ยังไม่มีชุดเทสต์ (ต้องติดตั้ง Package ใหม่ ต้องถามก่อน)
- Issue จาก Characterization Test (Lab 6.2) ยังไม่แก้: `toCsv` ไม่ครอบ `,`, `sortByCodeDesc` เรียงแบบข้อความ, `validateTicket` ยอมทศนิยม

## ปัญหาที่พบและสิ่งที่ลองแล้ว

- `npm run db:reset` ขณะ `npm run dev` รันอยู่ API ยังอ่านไฟล์ฐานข้อมูลเดิม ต้องหยุด dev แล้ว reset แล้วเปิดใหม่
- Playwright 1.65 ในโปรเจกต์ต้องการ Chromium 1255 แต่เครื่องมี 1234 ใช้ `executablePath` ชี้ 1234 แทน
- SLA ยังนับเวลานาฬิกา (`legacy/sla.ts` และ `sla-steps.ts` ใช้เป้าหมายชุดเดียวกัน) Standard/Basic ยังไม่มีคำว่า "ทำการ"

## ขั้นต่อไป (เรียงตามลำดับ)

1. Push `feature/dispatch-engineer` และเปิด PR พร้อมภาพหน้าจอ (ไม่ Merge)
2. Day 3: แทน `legacy/sla.ts` และ `sla-steps.ts` ด้วย SLA Engine ที่นับเวลาทำการ
3. ตกลงขอบเขตหน้าจอติดตามสถานะ Dispatch และกติกาการส่งช่างซ้ำ
