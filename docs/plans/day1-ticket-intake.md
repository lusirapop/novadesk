# แผนพัฒนา: รับแจ้งเหตุและค้นหา Ticket (AC-1 ถึง AC-6)

## Context
ทำ Workshop Day 1 ตอนนี้ API มี `createTicket()` แต่ยังไม่มี route POST ยังไม่มีฟิลด์ `channel` ยังไม่ตรวจว่าสัญญาเป็นของลูกค้าและยังไม่หมดอายุ `nextTicketCode` เรียงแบบ String (บั๊ก) และ GET ยังไม่รับ query ส่วนหน้า /tickets ยังไม่มีช่องค้นหา ตัวกรอง และปุ่มรับแจ้งเหตุ

สิ่งที่ผู้ใช้ตัดสินใจแล้ว:
- `channel` เป็น enum `phone | email | line | portal` และต้องระบุทุกครั้ง
- ฟอร์มรับแจ้งเหตุเป็น Dialog บนหน้า /tickets
- แก้ `nextTicketCode` ให้เทียบเป็นตัวเลข และเรียงคิวตาม SLA

ข้อจำกัด: ห้ามติดตั้ง Package ใหม่ ห้ามแก้ไฟล์ใน `apps/api/src/legacy/` ห้ามแก้ Migration ที่มีอยู่แล้ว

## ขั้นที่ 0 (ทำทันทีเมื่ออนุมัติ แล้วหยุด)
บันทึกแผนนี้ทั้งฉบับเป็นไฟล์ `docs/plans/day1-ticket-intake.md` แล้วหยุดรอคำสั่ง ยังไม่เริ่มขั้นที่ 1

---

## ขั้นที่ 1: API

### ไฟล์ที่จะแก้
- **`apps/api/src/db/schema.ts`** เพิ่ม `TICKET_CHANNELS = ['phone','email','line','portal'] as const` และคอลัมน์ `channel: text('channel', { enum: TICKET_CHANNELS }).notNull().default('phone')` ใส่ default เพื่อให้แถวเดิมและ seed ยังใช้ได้ ส่วน API บังคับให้ส่งค่านี้ผ่าน Zod
- **`apps/api/src/lib/errors.ts`** เพิ่ม `unprocessable(code, message)` ที่ตอบ 422
- **`apps/api/src/modules/tickets/ticket-schema.ts`**
  - เพิ่ม `channel: z.enum(TICKET_CHANNELS, ...)` พร้อมข้อความไทยใน `createTicketInput`
  - เพิ่ม `listTicketsQuery` ที่รับ `q` (trim, max 100), `status` (enum `TICKET_STATUSES`), `tier` (enum `CONTRACT_TIERS`), `customerId` ทุกตัว optional
- **`apps/api/src/modules/tickets/ticket-code.ts`** เปลี่ยนการหาเลขล่าสุดเป็น `max(CAST(substr(code, 4) AS INTEGER))` ผ่าน `sql` ของ Drizzle ไม่เรียงแบบ String อีกต่อไป
- **`apps/api/src/modules/tickets/ticket-service.ts`**
  - `createTicket` เรียงลำดับใหม่ดังนี้
    1. ตรวจว่ามีลูกค้า ถ้าไม่พบตอบ 422 `CUSTOMER_NOT_FOUND`
    2. ตรวจว่ามีสัญญา ถ้าไม่พบตอบ 422 `CONTRACT_NOT_FOUND`
    3. ถ้า `contract.customerId !== customerId` ตอบ 422 `CONTRACT_CUSTOMER_MISMATCH` เช่น "บันทึกไม่ได้ สัญญา MA-2569-014 ไม่ใช่สัญญาของบจ.พฤกษาฟู้ดส์ เลือกสัญญาของลูกค้ารายนี้"
    4. ถ้า `!isContractActive(contract, ...)` ตอบ 422 `CONTRACT_INACTIVE` ด้วยข้อความตาม design.md §7: "บันทึกไม่ได้ สัญญา MA-2568-031 สิ้นสุดแล้วเมื่อ 30 ก.ย. 2569 เลือกสัญญาที่ยังใช้งานอยู่ หรือแจ้งผู้ดูแลลูกค้า" และถ้าสัญญายังไม่เริ่ม ให้ใช้ข้อความ "…จะเริ่มเมื่อ …"
    5. ออกเลขด้วย `nextTicketCode` แล้วบันทึก Ticket (รวม `channel`) และ ticket_event ใน `db.transaction` เดียวกัน
  - `listTickets(db, now, filter)` สร้าง `where` แบบ `and(...)` จาก `ne(status,'resolved')` หรือ `eq(status, filter.status)`, `eq(contracts.tier)` และ `eq(tickets.customerId)` ส่วน `q` ใช้ `or(like(tickets.code), like(tickets.title), like(customers.name), like(contracts.number))` ด้วย `%q%` (escape `%` กับ `_`) จากนั้นยังใช้ `toTicketRow` เดิม (เรียกใช้ได้ แต่ไม่แก้ไฟล์ legacy) แล้วเรียงด้วยฟังก์ชันใหม่ `sortByNextSla` แทน `sortByCodeDesc`
- **`apps/api/src/modules/tickets/ticket-routes.ts`**
  - `.get('/')` ใช้ `parseOrThrow(listTicketsQuery, c.req.query())`
  - เพิ่ม `.post('/')` ใช้ `parseOrThrow(createTicketInput, await c.req.json())` แล้วตอบ 201 พร้อม Ticket ที่สร้าง
- **`apps/api/src/db/seed.ts` และ `test-utils.ts`** ใส่ `channel` ให้ Ticket ตัวอย่างบางรายการ ไม่บังคับ เพราะมี default อยู่แล้ว

### ไฟล์ที่จะสร้าง
- **Migration ใหม่** `apps/api/drizzle/0002_*.sql` สร้างด้วย `npm run db:generate` เท่านั้น ห้ามเขียนเอง
- **`apps/api/src/lib/thai-date.ts`** มี `toThaiDateString(date): 'YYYY-MM-DD'` (เวลา UTC+7) และ `formatThaiDate('2026-09-30') → '30 ก.ย. 2569'` เขียนใหม่แบบมี type แทนการเรียก `formatThaiDate` ใน legacy
- **`apps/api/src/modules/tickets/ticket-sort.ts`** มี `sortByNextSla(rows)` เรียง `sla.remainingMinutes` จากน้อยไปมาก ให้ `state === 'paused'` อยู่ท้ายสุด และถ้าเวลาเท่ากันให้เรียงตามเลข Ticket แบบตัวเลข
- **`apps/api/src/lib/thai-date.test.ts`** และ **`ticket-sort.test.ts`**

### เทสต์ (ใน `tickets.test.ts` ใช้ `app.request()` กับ in-memory DB)
**POST /api/tickets: กรณีปกติ**
- สร้างด้วยข้อมูลครบ ได้ 201, `code` = `ND-2045`, `status` = `new`, `reportedAt` = `TEST_NOW`, `channel` ตรงกับที่ส่ง และมี ticket_event "รับแจ้งเหตุ ND-2045"
- Ticket ที่สร้างแล้วแสดงใน GET /api/tickets

**POST /api/tickets: กรณีขอบ**
- ไม่ส่ง `channel` หรือส่งค่านอก enum ได้ 400 `VALIDATION_ERROR`
- `priority` เป็น 0, 5 หรือ 2.5 ได้ 400
- `title` เป็นช่องว่างล้วน หรือยาว 201 ตัวอักษร ได้ 400
- body ไม่ใช่ JSON ได้ 400 `INVALID_JSON`
- สัญญาของลูกค้ารายอื่น ได้ 422 `CONTRACT_CUSTOMER_MISMATCH` พร้อมข้อความไทย
- สัญญาหมดอายุ (`ma-2568-031` ของ `cus-pruksa-foods`) ได้ 422 `CONTRACT_INACTIVE` และข้อความต้องตรงกับ design.md ทุกตัวอักษร
- วันสุดท้ายของสัญญายังบันทึกได้ (ตั้ง `now` ให้เป็นวันที่ endDate ตามเวลาไทย เช่น 23:30 น.)
- ลูกค้าหรือสัญญาไม่มีอยู่ ได้ 422
- ตอบ 422 แล้วต้องไม่มี Ticket หรือ event ใหม่ในฐานข้อมูล

**nextTicketCode**
- ฐานข้อมูลว่าง ได้ `ND-1`
- มี `ND-999` กับ `ND-2044` ได้ `ND-2045` (กรณีนี้ชี้บั๊กเดิม)
- มี `ND-9` กับ `ND-10` ได้ `ND-11`

**GET /api/tickets**
- `q=ND-2042` ค้นตามเลข, `q=Wi-Fi` ค้นตามเรื่อง, `q=เวชธารา` ค้นตามลูกค้า, `q=MA-2569-014` ค้นตามเลขสัญญา
- ค้นแบบไม่สนตัวพิมพ์เล็กใหญ่ (`wi-fi`)
- `q` มี `%` ต้องไม่กลายเป็น wildcard
- `status=acknowledged`, `tier=premium`, `customerId=...` และกรองหลายตัวพร้อมกัน
- `status=resolved` ต้องคืน Ticket ที่ปิดแล้ว
- `tier=gold` หรือ `status=xxx` ได้ 400
- ไม่พบผลลัพธ์ ได้ `items: []` และ `total: 0`
- ปรับเทสต์เดิม "เรียงจากเลขใหม่ไปเก่า" เป็นเรียงตาม SLA โดยให้ ND-2027 (waiting_customer) อยู่ท้ายสุด

**ticket-sort / thai-date** (unit)
- breach ติดลบมาก, risk และ ok เรียงถูกต้อง, paused อยู่ท้ายแม้เวลาที่เหลือจะน้อย, เวลาเท่ากันให้เรียงตามเลขแบบตัวเลข
- `toThaiDateString` ที่ 2026-09-30T17:30Z ได้ `2026-10-01` (ข้ามวันตามเวลาไทย)

---

## ขั้นที่ 2: UI (อ่าน Mockup `01-ticket-list.png` และ design.md ก่อนเขียน)

### ไฟล์ที่จะแก้
- **`apps/web/src/lib/api.ts`** เพิ่ม `postJson<T>()` (โยน Error พร้อม `code` และ `message` จาก API), type `Customer`, `Contract`, `TicketChannel`, `CreateTicketBody`
- **`apps/web/src/pages/TicketListPage.tsx`**
  - หัวข้อ "คิวงาน" และคำอธิบาย "Ticket ที่ยังไม่ปิด N รายการ … เรียงตามเวลาที่เหลือของ SLA ขั้นถัดไป"
  - แถวตัวกรอง ลูกค้า และ สัญญา (โหลดสัญญาตามลูกค้าที่เลือก) ใช้ `<select>` จัดรูปแบบตาม Mockup พร้อมไอคอน `chevron-down`
  - เก็บค่าค้นหาและตัวกรองใน URL search params (`useSearchParams`) แล้ว fetch `/api/tickets?…` ใหม่ (debounce ช่องค้นหาประมาณ 250ms) ใช้ AbortController ยกเลิกคำขอเก่า
  - ตาราง: เส้นซ้าย 3px ตาม `sla.state` (`shadow-[inset_3px_0_0_var(--color-sla-*)]`), คอลัมน์ช่างใช้ Avatar, คอลัมน์ SLA ใช้ `SlaFuse`, ตัวเลขเวลาใช้ `tabular-nums`
  - หน้าว่างเมื่อค้นไม่พบ เช่น "ไม่พบ Ticket ที่ตรงกับ "…" ลองค้นด้วยเลข Ticket หรือชื่อลูกค้า"
  - หลังบันทึกสำเร็จ ปิด Dialog โหลดรายการใหม่ และแสดงข้อความ "รับแจ้งเหตุ ND-xxxx แล้ว" (`role="status"`)
- **`apps/web/src/components/AppLayout.tsx`** เพิ่มแถบด้านบน (ช่องค้นหาพร้อม `kbd /` และปุ่มหลัก "รับแจ้งเหตุ" ไอคอน `plus`) ตาม Mockup โดยส่ง state ค้นหาและการเปิด Dialog ผ่าน search params (`?q=` และ `?new=1`) เพื่อไม่ต้องใช้ context
- **`apps/web/src/components/TicketBadges.tsx`** ไม่ต้องแก้ ยกเว้นต้องปรับ export

### ไฟล์ที่จะสร้าง
- **`apps/web/src/components/SlaFuse.tsx`** props `state, usedPercent, label, target` ใช้ `.fuse` และ `data-state` จาก `novadesk.css` ซึ่งมีอยู่แล้ว
- **`apps/web/src/components/EngineerAvatar.tsx`** แสดงอักษรย่อบน `bg-avatar` ถ้ายังไม่มีช่างแสดงวงเส้นประกับไอคอน `user` และลิงก์ "ส่งช่าง" (ตอนนี้ลิงก์ไป `/tickets/:code` ซึ่งยังไม่มีหน้า ให้แสดงเป็นข้อความลิงก์เฉย ๆ)
- **`apps/web/src/components/TicketIntakeDialog.tsx`** ใช้ `<dialog>` ของ HTML ไม่ต้องลง Package มีช่อง ลูกค้า (required) → สัญญา (required, ปิดไว้จนกว่าจะเลือกลูกค้า, แสดงเลขสัญญาพร้อม tier และวันสิ้นสุด), เรื่อง, ระดับความสำคัญ P1-P4, ช่องทางแจ้ง, ต้องไปหน้างาน (checkbox) ปุ่ม "บันทึก Ticket" ปิดไว้จนกว่าจะเลือกลูกค้าและสัญญา Error 422 แสดงข้อความจาก API ใน `role="alert"` Esc ปิด Dialog โฟกัสช่องแรกเมื่อเปิด และคืนโฟกัสให้ปุ่มเมื่อปิด
- **`apps/web/src/hooks/useSlashFocus.ts`** กด `/` เพื่อโฟกัสช่องค้นหา ยกเว้นตอนพิมพ์อยู่ใน input, textarea หรือ select

### เทสต์ UI
Web ยังไม่มี test runner และห้ามลง Package จึงตรวจด้วยภาพหน้าจอและการลองใช้มือ (ดูหัวข้อวิธีตรวจผล)

---

## วิธีตรวจผล
1. `npm run db:generate` แล้วตรวจไฟล์ `0002_*.sql` ว่ามีแค่ `ALTER TABLE tickets ADD channel …`
2. `npm run db:reset` แล้วตามด้วย `npm test` และ `npm run typecheck` ต้องผ่านทั้งหมด จากนั้นรัน `npm run lint`
3. `npm run dev` แล้วลอง `curl` POST กรณีปกติ สัญญาหมดอายุ และสัญญาของลูกค้าผิดราย และ GET `?q=` กับตัวกรอง
4. `npm run shot -- /tickets` เทียบกับ `docs/design/mockups/png/01-ticket-list.png` ทั้งแถบบน ตัวกรอง Fuse เส้นซ้าย และ Avatar
5. ถ่ายภาพ Dialog ที่เปิดอยู่ (`/tickets?new=1`) และภาพ Error 422
6. ลองด้วยคีย์บอร์ด: `/` โฟกัสช่องค้นหา, Tab ผ่านทุก Control และเห็น focus ring, Esc ปิด Dialog
7. ตรวจว่าไม่มีไฟล์ใน `legacy/` หรือ Migration เดิมใน `git diff` และ `package.json` กับ lock ไม่เปลี่ยน

## นอกขอบเขต
- แท็บกรอง (ทั้งหมด/ใกล้เกิน/เกิน/ต้องไปหน้างาน/รอลูกค้า) และตัวกรองทีมกับช่าง: Mockup มีแต่ AC ไม่ได้ระบุ ต้องยืนยันก่อนทำ
- การแบ่งหน้า ("แสดง 1-8 จาก 41", "หน้าถัดไป")
- เมนูซ้ายอื่น ๆ และตัวเลขนับในเมนู
- SLA Engine ใหม่ (เวลาทำการและวันหยุด) ยังใช้ `legacy/sla.ts` ข้อความของ Standard และ Basic จึงยังไม่ตรง Mockup ("SLA 1 วัน" แทน "1 วันทำการ")
- หน้ารายละเอียด Ticket และการส่งช่างจริง (Day 2)
- เลือกหน้างาน (`siteId`) ในฟอร์ม: API รับค่านี้อยู่แล้ว แต่ UI ยังไม่ทำ
- ป้องกันเลข Ticket ชนกันเมื่อมีคำขอพร้อมกันหลายเครื่อง (unique constraint ช่วยกันไว้ระดับหนึ่ง และ SQLite เขียนได้ทีละคำขออยู่แล้ว)
