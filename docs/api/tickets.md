# Tickets API

Base URL ระหว่างพัฒนา: `http://localhost:3000` (หน้าเว็บเรียกผ่าน `/api` ที่ Vite ส่งต่อให้)

ทุก Error ตอบรูปแบบเดียวกัน `{ "error": { "code": "...", "message": "..." } }` โดย `message` เป็นภาษาไทยที่บอกว่าเกิดอะไรขึ้นและต้องทำอะไรต่อ

ตัวอย่าง Response ทั้งหมดในหน้านี้ได้จากการเรียก API จริงด้วยข้อมูลเทสต์ (`seedBasic`) ที่เวลา 3 ธ.ค. 2569 14:00 น.

## POST /api/tickets

รับแจ้งเหตุใหม่ ผูกกับลูกค้าและสัญญา MA ที่ยังใช้งานอยู่ ระบบออกเลข `ND-<ตัวเลข>` ให้ สถานะเริ่มต้นเป็น `new` และบันทึกเวลารับแจ้ง (`reportedAt`) พร้อมเหตุการณ์ "รับแจ้งเหตุ ND-xxxx"

### Request body

| Field            | ชนิด     | จำเป็น | กติกา                                                           |
| ---------------- | ------- | ----- | -------------------------------------------------------------- |
| `customerId`     | string  | ✅    | รหัสลูกค้า                                                        |
| `contractId`     | string  | ✅    | สัญญาต้องเป็นของลูกค้ารายนั้น และยังใช้งานอยู่ ณ วันที่รับแจ้งตามเวลาประเทศไทย |
| `title`          | string  | ✅    | ตัดช่องว่างหัวท้าย ยาว 1-200 ตัวอักษร                                 |
| `priority`       | number  | ✅    | จำนวนเต็ม 1-4 (P1 วิกฤต ถึง P4 คำขอบริการ)                         |
| `channel`        | string  | ✅    | `phone`, `email`, `line` หรือ `portal`                          |
| `requiresOnsite` | boolean |       | ต้องไปหน้างานหรือไม่ ค่าเริ่มต้น `false`                               |
| `siteId`         | string  |       | หน้างาน                                                         |
| `description`    | string  |       | รายละเอียด ไม่เกิน 5000 ตัวอักษร                                    |

```http
POST /api/tickets
Content-Type: application/json

{
  "customerId": "cus-vejthara",
  "contractId": "ma-2569-014",
  "title": "Wi-Fi ห้องฉุกเฉินใช้งานไม่ได้",
  "priority": 1,
  "channel": "phone",
  "requiresOnsite": true
}
```

### 201 Created

```json
{
  "id": 7,
  "code": "ND-2045",
  "customerId": "cus-vejthara",
  "contractId": "ma-2569-014",
  "siteId": null,
  "title": "Wi-Fi ห้องฉุกเฉินใช้งานไม่ได้",
  "description": "",
  "priority": 1,
  "status": "new",
  "channel": "phone",
  "requiresOnsite": true,
  "engineerId": null,
  "pausedReason": null,
  "reportedAt": "2026-12-03T07:00:00.000Z",
  "acknowledgedAt": null,
  "onsiteAt": null,
  "resolvedAt": null,
  "createdAt": "2026-12-11T02:06:14.756Z",
  "contract": {
    "id": "ma-2569-014",
    "number": "MA-2569-014",
    "customerId": "cus-vejthara",
    "tier": "premium",
    "startDate": "2026-04-01",
    "endDate": "2027-03-31"
  }
}
```

### Error

| Status | `code`                       | เมื่อ                                       |
| ------ | ---------------------------- | ----------------------------------------- |
| 400    | `VALIDATION_ERROR`           | ข้อมูลไม่ครบหรือไม่ตรงกติกาในตาราง Request body |
| 400    | `INVALID_JSON`               | body ไม่ใช่ JSON                            |
| 422    | `CUSTOMER_NOT_FOUND`         | ไม่พบลูกค้า                                  |
| 422    | `CONTRACT_NOT_FOUND`         | ไม่พบสัญญา                                  |
| 422    | `CONTRACT_CUSTOMER_MISMATCH` | สัญญาไม่ใช่ของลูกค้ารายนั้น                      |
| 422    | `CONTRACT_INACTIVE`          | สัญญาสิ้นสุดแล้ว หรือยังไม่เริ่ม                    |

ตอบ 400 หรือ 422 แล้วจะไม่มี Ticket หรือเหตุการณ์ใหม่ในฐานข้อมูล

```json
// 422 สัญญาสิ้นสุดแล้ว (cus-pruksa-foods + ma-2568-031)
{
  "error": {
    "code": "CONTRACT_INACTIVE",
    "message": "บันทึกไม่ได้ สัญญา MA-2568-031 สิ้นสุดแล้วเมื่อ 30 ก.ย. 2569 เลือกสัญญาที่ยังใช้งานอยู่ หรือแจ้งผู้ดูแลลูกค้า"
  }
}

// 422 สัญญาไม่ใช่ของลูกค้า (cus-vejthara + ma-2569-003)
{
  "error": {
    "code": "CONTRACT_CUSTOMER_MISMATCH",
    "message": "บันทึกไม่ได้ สัญญา MA-2569-003 ไม่ใช่สัญญาของรพ.เวชธารา เลือกสัญญาของลูกค้ารายนี้"
  }
}

// 400 channel และ priority ไม่ถูกต้อง
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "ข้อมูลไม่ถูกต้อง priority: ระดับความสำคัญต้องเป็น 1-4, channel: ต้องเลือกช่องทางแจ้ง (phone, email, line หรือ portal)"
  }
}
```

## GET /api/tickets

รายการ Ticket พร้อมค้นหาและตัวกรอง เรียงตามเวลาที่เหลือของ SLA ขั้นถัดไปจากน้อยไปมาก Ticket ที่หยุดนับ (`paused`) อยู่ท้ายสุด ถ้าเวลาเท่ากันเรียงตามเลข Ticket แบบตัวเลข

### Query parameters (ไม่บังคับทั้งหมด)

| Parameter    | กติกา                                                                                                                               |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `q`          | ค้นจากเลข Ticket, เรื่อง, ชื่อลูกค้า และเลขสัญญา แบบมีคำนี้อยู่ในข้อความ ไม่สนตัวพิมพ์เล็กใหญ่ (ASCII) `%` และ `_` เป็นตัวอักษรธรรมดา ยาวไม่เกิน 100 ตัวอักษร |
| `status`     | `new`, `acknowledged`, `in_progress`, `en_route`, `waiting_customer`, `resolved` ถ้าไม่ระบุจะคืนเฉพาะ Ticket ที่ยังไม่ปิด (ไม่ใช่ `resolved`) |
| `tier`       | `premium`, `standard`, `basic`                                                                                                     |
| `customerId` | รหัสลูกค้า                                                                                                                            |

ระบุหลายตัวพร้อมกันได้ ทุกเงื่อนไขต้องตรง (AND)

```http
GET /api/tickets?q=Wi-Fi
```

### 200 OK

`sla` ยังคำนวณจาก `legacy/sla.ts` (นับเวลานาฬิกา ไม่ใช่เวลาทำการ)

```json
{
  "items": [
    {
      "id": 5,
      "code": "ND-2042",
      "title": "Wi-Fi ชั้น 3 อาคารผู้ป่วยนอกใช้งานไม่ได้",
      "priority": 2,
      "priorityLabel": "P2 สูง",
      "status": "acknowledged",
      "statusLabel": "ตอบรับแล้ว",
      "requiresOnsite": true,
      "reportedAt": "2026-12-03T05:25:00.000Z",
      "reportedAtText": "3 ธ.ค. 2569 12:25",
      "customer": { "id": "cus-vejthara", "name": "รพ.เวชธารา" },
      "contract": {
        "id": "ma-2569-014",
        "number": "MA-2569-014",
        "tier": "premium",
        "tierLabel": "Premium"
      },
      "engineer": null,
      "sla": {
        "stage": "onsite",
        "stageName": "ถึงหน้างาน",
        "state": "risk",
        "remainingMinutes": 25,
        "usedPercent": 79,
        "label": "ถึงหน้างาน เหลือ 25 นาที",
        "target": "SLA 2 ชม."
      }
    }
  ],
  "total": 1
}
```

### Error

| Status | `code`             | เมื่อ                                             |
| ------ | ------------------ | ----------------------------------------------- |
| 400    | `VALIDATION_ERROR` | `status` หรือ `tier` ไม่อยู่ในรายการ หรือ `q` ยาวเกิน |

```json
// GET /api/tickets?tier=gold
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "ข้อมูลไม่ถูกต้อง tier: ระดับสัญญาต้องเป็น premium, standard หรือ basic"
  }
}
```
