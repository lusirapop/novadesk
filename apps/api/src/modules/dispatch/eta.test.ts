import { describe, expect, it } from 'vitest'
import { etaMinutes, haversineKm } from './eta'

// จุดอ้างอิงจากสเปก docs/specs/dispatch.md (ข้อมูลสมมติ)
const VEJTHARA_OPD = { lat: 13.7645, lng: 100.5312 }
const OFFICE = { lat: 13.7466, lng: 100.5393 }
const SUKANYA = { lat: 13.721, lng: 100.529 }

describe('haversineKm (AC-2: ระยะทางแบบ Haversine R = 6371 กม.)', () => {
  it('จุดเดียวกันได้ระยะ 0 กม.', () => {
    expect(haversineKm(VEJTHARA_OPD, VEJTHARA_OPD)).toBe(0)
  })

  it('สำนักงาน NovaDesk ถึงอาคารผู้ป่วยนอก รพ.เวชธารา ได้ประมาณ 2.174 กม.', () => {
    expect(haversineKm(OFFICE, VEJTHARA_OPD)).toBeCloseTo(2.174, 2)
  })

  it('ตำแหน่งสุกัญญาถึงอาคารผู้ป่วยนอก ได้ประมาณ 4.843 กม.', () => {
    expect(haversineKm(SUKANYA, VEJTHARA_OPD)).toBeCloseTo(4.843, 2)
  })

  it('สลับจุดต้นทางปลายทางแล้วได้ระยะเท่าเดิม', () => {
    expect(haversineKm(OFFICE, VEJTHARA_OPD)).toBeCloseTo(haversineKm(VEJTHARA_OPD, OFFICE), 10)
  })

  it('ละติจูดต่างกัน 1 องศาบนเส้นเมริเดียนเดียวกัน ได้ 2 * pi * 6371 / 360 กม. (พิสูจน์ว่าใช้ R = 6371)', () => {
    const expected = (2 * Math.PI * 6371) / 360
    expect(haversineKm({ lat: 0, lng: 100 }, { lat: 1, lng: 100 })).toBeCloseTo(expected, 6)
  })

  it('ลองจิจูดต่างกัน 1 องศาที่เส้นศูนย์สูตร ได้ระยะเท่ากับละติจูด 1 องศา', () => {
    const expected = (2 * Math.PI * 6371) / 360
    expect(haversineKm({ lat: 0, lng: 100 }, { lat: 0, lng: 101 })).toBeCloseTo(expected, 6)
  })

  it('ลองจิจูดต่างกัน 1 องศาที่ละติจูดสูง ระยะสั้นลงตามโคไซน์ของละติจูด', () => {
    const equator = haversineKm({ lat: 0, lng: 100 }, { lat: 0, lng: 101 })
    const lat60 = haversineKm({ lat: 60, lng: 100 }, { lat: 60, lng: 101 })
    expect(lat60 / equator).toBeCloseTo(0.5, 2)
  })

  it('จุดตรงข้ามโลกได้ครึ่งเส้นรอบวง (pi * 6371 กม.)', () => {
    expect(haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 180 })).toBeCloseTo(Math.PI * 6371, 6)
  })

  it('ข้ามเส้นเมริเดียนที่ 180 องศาแล้วยังได้ระยะสั้นที่ถูกต้อง', () => {
    const expected = (2 * Math.PI * 6371) / 360
    expect(haversineKm({ lat: 0, lng: 179.5 }, { lat: 0, lng: -179.5 })).toBeCloseTo(expected, 6)
  })
})

describe('etaMinutes (AC-2: ETA = ปัดขึ้น(กม. / 30 * 60) + เวลาเตรียมตัว)', () => {
  it('ช่างว่าง (available) เตรียมตัว 10 นาที: 2.174 กม. = 5 + 10 = 15 นาที', () => {
    expect(etaMinutes(2.174, 'available')).toBe(15)
  })

  it('ช่างว่าง 4.843 กม. ปัดขึ้นจาก 9.69 เป็น 10 + 10 = 20 นาที', () => {
    expect(etaMinutes(4.843, 'available')).toBe(20)
  })

  it('ช่างติดงานอื่น (busy) เตรียมตัว 40 นาที: 2.174 กม. = 5 + 40 = 45 นาที', () => {
    expect(etaMinutes(2.174, 'busy')).toBe(45)
  })

  it.each(['busy', 'en_route', 'onsite'])('สถานะ %s ใช้เวลาเตรียมตัว 40 นาที', (status) => {
    expect(etaMinutes(0, status)).toBe(40)
    expect(etaMinutes(3, status)).toBe(46)
  })

  it('ระยะ 0 กม. ช่างว่างได้เฉพาะเวลาเตรียมตัว 10 นาที', () => {
    expect(etaMinutes(0, 'available')).toBe(10)
  })

  it('ช่างที่กำลังเดินทาง (en_route) ระยะ 0 กม. (ช่างวิชัยในสเปก) ได้ 40 นาที', () => {
    expect(etaMinutes(0, 'en_route')).toBe(40)
  })

  it('ระยะที่หารลงตัวพอดีไม่ถูกปัดขึ้นเพิ่ม: 15 กม. = 30 นาทีเดินทาง + 10', () => {
    expect(etaMinutes(15, 'available')).toBe(40)
  })

  it('ระยะที่เกินพอดีเพียงเล็กน้อยถูกปัดขึ้นเป็นนาทีถัดไป: 0.001 กม. = 1 + 10', () => {
    expect(etaMinutes(0.001, 'available')).toBe(11)
  })

  it('ระยะ 7.5 กม. = 15 นาทีเดินทาง ช่างว่างได้ 25 นาที', () => {
    expect(etaMinutes(7.5, 'available')).toBe(25)
  })

  it('ระยะไกลขึ้น ETA ไม่ลดลง (ช่างสถานะเดียวกัน)', () => {
    const distances = [0, 0.5, 1, 2.174, 4.843, 10, 29.9]
    const etas = distances.map((d) => etaMinutes(d, 'available'))
    expect(etas).toEqual([...etas].sort((a, b) => a - b))
  })

  it('ผลลัพธ์เป็นจำนวนเต็มเสมอ', () => {
    for (const d of [0.123, 1.777, 4.843, 12.345]) {
      expect(Number.isInteger(etaMinutes(d, 'available'))).toBe(true)
    }
  })
})
