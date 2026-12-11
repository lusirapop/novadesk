# HANDOFF (อัปเดต 3 ธ.ค. 2569 จบ Workshop Day 1)

## เสร็จวันนี้ (Branch `feature/ticket-intake`)

- CLAUDE.md ของทีม import `@docs/design/design.md` แล้ว
- แผนที่อนุมัติ: `docs/plans/day1-ticket-intake.md`
- API (AC-1 ถึง AC-4): `POST /api/tickets` ตรวจลูกค้า สัญญา และวันสิ้นสุดตามเวลาไทย (422) / `GET /api/tickets?q=&status=&tier=&customerId=` เรียงตาม SLA ขั้นถัดไป
- Migration `0002`: เพิ่มคอลัมน์ `tickets.channel` (phone, email, line, portal)
- `nextTicketCode` เทียบเลขเป็นตัวเลข แก้บั๊ก ND-999 กับ ND-1000 (Issue #1)
- UI (AC-5, AC-6): หน้า /tickets มีแถบค้นหา (กด `/`), ตัวกรองลูกค้าและสัญญา, Dialog รับแจ้งเหตุ, Fuse SLA และ Avatar ช่าง
- `npm test` ผ่าน 52/52, typecheck และ lint ผ่าน

## ไฟล์สำคัญ

- API: `apps/api/src/modules/tickets/` (service, routes, schema, ticket-sort, tests), `apps/api/src/lib/thai-date.ts`
- Web: `apps/web/src/pages/TicketListPage.tsx`, `components/AppLayout.tsx` (แถบบน), `TicketIntakeDialog.tsx`, `SlaFuse.tsx`, `EngineerAvatar.tsx`

## ยังค้าง

- แท็บกรอง (ใกล้เกิน/เกิน/ต้องไปหน้างาน/รอลูกค้า), ตัวกรองทีมและช่าง, แบ่งหน้า, เมนูซ้ายอื่น: ต้องยืนยันขอบเขตก่อนทำ
- ตัวกรองสัญญายังกรองที่หน้าเว็บ (API ยังไม่มี `contractId`)
- ฟอร์มยังไม่ให้เลือกหน้างาน (`siteId`) แม้ API จะรับค่านี้แล้ว
- SLA ยังใช้ `legacy/sla.ts` (นับเวลานาฬิกา ไม่ใช่เวลาทำการ) เป็นงานวันที่ 3

## Issue ใหม่จาก Characterization Test (Lab 6.2 ยังไม่แก้)

- `toCsv` ไม่ครอบชื่อลูกค้าด้วย `"` ชื่อที่มี `,` ทำให้คอลัมน์ CSV เลื่อน
- `sortByCodeDesc` เรียงเลข Ticket แบบข้อความ (ND-999 มาก่อน ND-1000) และเรียงทับ Array เดิม
- `validateTicket` ยอมให้ระดับความสำคัญเป็นทศนิยม เช่น 2.5

## ข้อควรระวังสำหรับพรุ่งนี้ (Day 2: รายละเอียด Ticket และการส่งช่าง)

- ดึงโค้ดล่าสุดแล้วรัน `npm run db:reset` ก่อน เพราะมี Migration ใหม่
- "ส่งช่าง" ในคิวงานยังเป็นข้อความเฉย ๆ เพราะยังไม่มีหน้า `/tickets/:code` (Mockup `02-ticket-detail.png`)
- `npm run shot` ต้องใช้ Chromium ของ Playwright รุ่นใหม่ ถ้า Error ให้รัน `npx playwright install chromium`
- ต้องติดตั้ง GitHub CLI และรัน `gh auth login` ก่อนเปิด Pull Request
