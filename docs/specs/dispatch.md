# สเปก: ส่งช่างไปหน้างานและติดตามสถานะ (Workshop Day 2)

อ้างอิง Mockup `docs/design/mockups/png/02-ticket-detail.png` และหัวข้อ "รายละเอียด Ticket และการส่งช่าง" ใน design.md
สเปกนี้ครอบคลุม API (AC-1 ถึง AC-6) ส่วนหน้าจอ (AC-7) ทำใน Lab 10.3

## ข้อมูลที่มีอยู่แล้ว (ตรวจจากฐานข้อมูลจริงผ่าน DBHub)

- `engineers`: `lat`, `lng` (ตำแหน่งล่าสุด), `status` = `available | busy | en_route | onsite | off`, `current_site_id` (หน้างานที่กำลังไปหรืออยู่)
- `sites`: `customer_id`, `lat`, `lng`
- `tickets`: `site_id`, `requires_onsite`, `engineer_id`, `reported_at`, `onsite_at`
- ยังไม่มีตาราง `dispatches` ต้องเพิ่ม (ดูหัวข้อ Schema)

## Acceptance Criteria

| รหัส  | เกณฑ์                                                                                                                                                                                                                         |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 | `GET /api/tickets/:code/engineer-suggestions` คืนรายชื่อช่างที่สถานะไม่ใช่ `off` เรียงตามเวลาเดินทางถึงหน้างานโดยประมาณ (ETA) น้อยไปมาก                                                                                                   |
| AC-2 | ETA (นาที) = ปัดขึ้นของ (ระยะทางกิโลเมตร ÷ 30 × 60) + เวลาเตรียมตัว 10 นาทีถ้าช่างว่าง (`available`) หรือ 40 นาทีถ้าช่างกำลังทำงานอื่น (`busy`, `en_route`, `onsite`) ระยะทางคำนวณแบบ Haversine (R = 6371 กม.) จากตำแหน่งล่าสุดของช่างถึงหน้างาน     |
| AC-3 | ช่างที่กำลังเดินทางหรืออยู่ที่หน้างานของ **ลูกค้ารายเดียวกัน** (`current_site_id` เป็นหน้างานของลูกค้าของ Ticket) ใช้ตำแหน่งหน้างานนั้นเป็นจุดเริ่ม ติดป้าย `sameCustomer: true` และถูกเรียงขึ้นก่อนถ้าไปถึงทัน SLA                                                |
| AC-4 | แต่ละรายการมี `fitsSla` และ `lateByMinutes` เทียบกับเวลาที่เหลือของขั้น "ถึงหน้างาน" (ใช้เป้าหมาย SLA เดิมของ `legacy/sla.ts` ไปก่อน)                                                                                                       |
| AC-5 | `POST /api/tickets/:code/dispatches` ส่งช่างได้เฉพาะ Ticket ที่ต้องไปหน้างาน ไม่เช่นนั้นตอบ 422 `ONSITE_NOT_REQUIRED` และมีการส่งช่างที่ยังไม่จบได้ครั้งละ 1 รายการ ไม่เช่นนั้นตอบ 409 `DISPATCH_ALREADY_ACTIVE`                                      |
| AC-6 | `PATCH /api/dispatches/:id` เปลี่ยนสถานะตามลำดับ `assigned → en_route → onsite → done` เท่านั้น ข้ามขั้นหรือย้อนตอบ 409 `INVALID_TRANSITION` เมื่อเป็น `onsite` บันทึก `onsiteAt` ของ Ticket และทุกการเปลี่ยนสถานะสร้างเหตุการณ์ใน `ticket_events` |
| AC-7 | หน้า `/tickets/:code` ตาม `02-ticket-detail.png`: ขั้น SLA 4 ขั้น (`<ol>` + `aria-current="step"`), แผงส่งช่างที่เป็น `role="listbox"` รองรับลูกศรขึ้นลง Enter และ Esc, ปุ่ม "ส่ง[ชื่อ]ไปหน้างาน" และ Toast "ส่ง[ชื่อ]ไปหน้างานแล้ว"                  |

## การตัดสินใจเพิ่มเติม (สเปกเดิมไม่ได้ระบุ)

- เวลาเตรียมตัวขึ้นกับสถานะช่างเท่านั้น ช่างลูกค้าเดียวกันที่สถานะ `en_route` หรือ `onsite` ยังใช้ 40 นาที เปลี่ยนแค่จุดเริ่ม
- เวลาที่เหลือของขั้นถึงหน้างาน = เป้าหมาย − (เวลาปัจจุบัน − `reported_at`) ไม่ว่า Ticket จะตอบรับแล้วหรือยัง เป้าหมาย: Premium 120, Standard 240, Basic 1440 นาที (นับเวลานาฬิกาเหมือน `legacy/sla.ts` SLA ตามเวลาทำการเป็นงานวันที่ 3)
- `fitsSla = eta <= remaining` และ `lateByMinutes = fitsSla ? 0 : eta − remaining`
- ลำดับการเรียง: (1) `sameCustomer && fitsSla` ก่อน (2) ETA น้อยไปมาก (3) ชื่อช่าง
- ตอนส่งช่าง: ช่างต้องมีอยู่และสถานะไม่ใช่ `off` (422) และตั้ง `tickets.engineer_id` เป็นช่างคนนั้น
- ยังไม่เปลี่ยน `tickets.status` ตามสถานะการส่งช่าง (สเปกไม่ได้ระบุ)

## Schema ที่ต้องเพิ่ม

ตาราง `dispatches` (สร้าง Migration ใหม่ด้วย `npm run db:generate` ห้ามแก้ Migration เดิม)

| คอลัมน์         | ชนิด                                                         | หมายเหตุ            |
| ------------- | ----------------------------------------------------------- | ------------------ |
| `id`          | integer PK autoincrement                                    |                    |
| `ticket_id`   | integer NOT NULL → tickets                                  | index              |
| `engineer_id` | text NOT NULL → engineers                                   |                    |
| `status`      | text NOT NULL enum `assigned`, `en_route`, `onsite`, `done` | ค่าเริ่มต้น `assigned` |
| `created_at`  | text NOT NULL                                               | ISO 8601 UTC       |
| `updated_at`  | text NOT NULL                                               | ISO 8601 UTC       |

## API

### GET /api/tickets/:code/engineer-suggestions

Response 200

```json
{
  "ticket": { "code": "ND-2042", "siteId": "site-vejthara-opd", "onsiteRemainingMinutes": 25 },
  "items": [
    {
      "engineer": {
        "id": "eng-pimchanok",
        "name": "...",
        "initials": "...",
        "team": "network",
        "status": "available"
      },
      "distanceKm": 2.17,
      "etaMinutes": 15,
      "sameCustomer": false,
      "fitsSla": true,
      "lateByMinutes": 0
    }
  ]
}
```

| Status | code                  | เมื่อ                  |
| ------ | --------------------- | -------------------- |
| 400    | `VALIDATION_ERROR`    | เลข Ticket ผิดรูปแบบ   |
| 404    | `NOT_FOUND`           | ไม่พบ Ticket          |
| 422    | `ONSITE_NOT_REQUIRED` | Ticket ไม่ต้องไปหน้างาน |
| 422    | `SITE_NOT_SET`        | Ticket ยังไม่มีหน้างาน   |

### POST /api/tickets/:code/dispatches

Request `{ "engineerId": "eng-pimchanok" }`

Response 201: Dispatch ที่สร้าง `{ id, ticketId, engineerId, status: "assigned", createdAt, updatedAt, engineer: { id, name, initials } }`
และสร้างเหตุการณ์ "ส่ง<ชื่อช่าง>ไปหน้างาน"

| Status | code                      | เมื่อ                          |
| ------ | ------------------------- | ---------------------------- |
| 400    | `VALIDATION_ERROR`        | ไม่ส่ง `engineerId`            |
| 404    | `NOT_FOUND`               | ไม่พบ Ticket                  |
| 422    | `ONSITE_NOT_REQUIRED`     | Ticket ไม่ต้องไปหน้างาน         |
| 422    | `ENGINEER_NOT_FOUND`      | ไม่พบช่าง                      |
| 422    | `ENGINEER_OFF_DUTY`       | ช่างสถานะ `off`               |
| 409    | `DISPATCH_ALREADY_ACTIVE` | Ticket มีการส่งช่างที่ยังไม่ `done` |

### PATCH /api/dispatches/:id

Request `{ "status": "en_route" }`

Response 200: Dispatch หลังเปลี่ยนสถานะ

| การเปลี่ยน               | ผล                                          | เหตุการณ์ใน ticket_events      |
| ---------------------- | ------------------------------------------- | ---------------------------- |
| `assigned → en_route`  | 200                                         | "<ชื่อช่าง> กำลังเดินทางไปหน้างาน" |
| `en_route → onsite`    | 200 และบันทึก `tickets.onsite_at` = เวลาปัจจุบัน | "<ชื่อช่าง> ถึงหน้างานแล้ว"        |
| `onsite → done`        | 200                                         | "<ชื่อช่าง> ทำงานที่หน้างานเสร็จ"   |
| อื่น ๆ (ข้ามขั้น ย้อน หรือซ้ำ) | 409 `INVALID_TRANSITION`                    | ไม่สร้าง                       |

| Status | code                 | เมื่อ                                      |
| ------ | -------------------- | ---------------------------------------- |
| 400    | `VALIDATION_ERROR`   | `id` ไม่ใช่ตัวเลข หรือ `status` ไม่อยู่ในรายการ |
| 404    | `NOT_FOUND`          | ไม่พบ Dispatch                            |
| 409    | `INVALID_TRANSITION` | ตามตารางด้านบน                            |

## ตัวอย่างการคำนวณ ETA (ND-2042 หน้างาน site-vejthara-opd 13.7645, 100.5312)

ND-2042 เป็นสัญญา Premium รับแจ้งเมื่อ 95 นาทีก่อน (ข้อมูลเทสต์) เวลาที่เหลือของขั้นถึงหน้างาน = 120 − 95 = **25 นาที**

| ช่าง                                          | จุดเริ่ม                      | ระยะทาง   | เดินทาง                         | เตรียมตัว | ETA    | fitsSla / lateBy                                           |
| -------------------------------------------- | -------------------------- | --------- | ------------------------------ | ------- | ------ | ---------------------------------------------------------- |
| eng-pimchanok (available)                    | 13.7466, 100.5393          | 2.174 กม. | ⌈2.174 ÷ 30 × 60⌉ = ⌈4.35⌉ = 5 | 10      | **15** | true / 0                                                   |
| eng-sukanya (available)                      | 13.7210, 100.5290          | 4.843 กม. | ⌈9.69⌉ = 10                    | 10      | **20** | true / 0                                                   |
| eng-piyanuch (busy)                          | 13.7466, 100.5393          | 2.174 กม. | 5                              | 40      | **45** | false / 20                                                 |
| eng-wichai (en_route ไปหน้างานของ รพ.เวชธารา) | ใช้หน้างาน site-vejthara-opd | 0 กม.     | 0                              | 40      | **40** | false / 15 · `sameCustomer: true` แต่ไม่ทัน SLA จึงไม่ถูกยกขึ้นก่อน |
