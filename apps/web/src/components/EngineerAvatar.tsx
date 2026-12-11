import { User } from 'lucide-react'
import { Link } from 'react-router'

type Props = { engineer: { name: string; initials: string } | null; ticketCode?: string }

// Avatar ช่าง: อักษรย่อ 2 ตัว ถ้ายังไม่มีช่างแสดงวงเส้นประคู่กับลิงก์ "ส่งช่าง" ไปหน้ารายละเอียด Ticket
export const EngineerAvatar = ({ engineer, ticketCode }: Props) =>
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
      {ticketCode ? (
        <Link to={`/tickets/${ticketCode}`} className="text-brand hover:underline">
          ส่งช่าง<span className="sr-only"> {ticketCode}</span>
        </Link>
      ) : (
        <span className="text-ink-2">ยังไม่มีช่าง</span>
      )}
    </span>
  )
