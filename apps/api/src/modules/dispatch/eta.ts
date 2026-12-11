// คำนวณระยะทางและเวลาเดินทางถึงหน้างานโดยประมาณ (AC-2) เป็นฟังก์ชันล้วน ไม่แตะฐานข้อมูล

export type LatLng = { lat: number; lng: number }

const EARTH_RADIUS_KM = 6371
/** ความเร็วเฉลี่ยที่ใช้ประมาณเวลาเดินทาง (กม./ชม.) */
const AVERAGE_SPEED_KMH = 30
/** เวลาเตรียมตัวเมื่อช่างว่าง */
const PREP_AVAILABLE_MINUTES = 10
/** เวลาเตรียมตัวเมื่อช่างกำลังทำงานอื่น (busy, en_route, onsite) */
const PREP_BUSY_MINUTES = 40

const toRadians = (degrees: number) => (degrees * Math.PI) / 180

/** ระยะทางเส้นตรงบนผิวโลกแบบ Haversine เป็นกิโลเมตร */
export const haversineKm = (a: LatLng, b: LatLng): number => {
  const dLat = toRadians(b.lat - a.lat)
  const dLng = toRadians(b.lng - a.lng)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)))
}

/**
 * ETA (นาที) = ปัดขึ้นของเวลาเดินทาง + เวลาเตรียมตัว
 * คูณ 60 ก่อนหาร 30 เพื่อเลี่ยงทศนิยมคลาดเคลื่อน (3 ÷ 30 × 60 ได้ 6.000000000000001)
 */
export const etaMinutes = (distanceKm: number, engineerStatus: string): number => {
  const travel = Math.ceil((distanceKm * 60) / AVERAGE_SPEED_KMH)
  const prep = engineerStatus === 'available' ? PREP_AVAILABLE_MINUTES : PREP_BUSY_MINUTES
  return travel + prep
}
