import { User } from 'lucide-react'

type Props = { engineer: { name: string; initials: string } | null }

// Avatar ช่าง: อักษรย่อ 2 ตัว ถ้ายังไม่มีช่างแสดงวงเส้นประคู่กับ "ส่งช่าง"
// หน้ารายละเอียด Ticket ยังไม่มี (Day 2) จึงแสดง "ส่งช่าง" เป็นข้อความสีแบรนด์ไปก่อน
export const EngineerAvatar = ({ engineer }: Props) =>
  engineer ? (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span className="inline-grid size-6.5 shrink-0 place-items-center rounded-full bg-avatar text-2xs font-semibold text-ink">
        {engineer.initials}
      </span>
      {engineer.name}
    </span>
  ) : (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span className="inline-grid size-6.5 shrink-0 place-items-center rounded-full border-[1.5px] border-dashed border-line-strong text-ink-3">
        <User aria-hidden="true" className="size-3.5" />
      </span>
      <span className="text-brand">ส่งช่าง</span>
    </span>
  )
