import { Check } from 'lucide-react'
import { useEffect } from 'react'

type Props = { message: string; onDone: () => void }

// Toast หลังทำงานสำเร็จ เช่น "ส่งวิชัยไปหน้างานแล้ว" ซ่อนเองหลัง 5 วินาที
// role="status" อยู่ในหน้าเสมอ โปรแกรมอ่านหน้าจอจึงอ่านข้อความทันทีที่เปลี่ยน
export const Toast = ({ message, onDone }: Props) => {
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(onDone, 5000)
    return () => clearTimeout(timer)
  }, [message, onDone])

  return (
    <div role="status" className="fixed right-8 bottom-8 z-10">
      {message ? (
        <div className="inline-flex items-center gap-2 rounded-md bg-ink px-4 py-3 font-medium text-surface shadow-lg">
          <Check aria-hidden="true" className="size-4 shrink-0" />
          {message}
        </div>
      ) : null}
    </div>
  )
}
