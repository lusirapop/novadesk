import { Gauge, Inbox, Plus, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useSearchParams } from 'react-router'
import { useSlashFocus } from '../hooks/useSlashFocus'

const navItems = [
  { to: '/tickets', label: 'คิวงาน', icon: Inbox },
  { to: '/sla', label: 'SLA วันนี้', icon: Gauge }
  // เมนูอื่นตาม Mockup (งานของฉัน, ทีม, สัญญา MA) ยังอยู่นอกขอบเขต
]

// แถบด้านบน: ช่องค้นหา (กด / เพื่อเริ่มค้นหา) และปุ่มหลัก "รับแจ้งเหตุ"
// ส่งค่าให้หน้าคิวงานผ่าน URL: ?q= สำหรับคำค้น และ ?new=1 เพื่อเปิดฟอร์มรับแจ้งเหตุ
const TopBar = () => {
  const [params, setParams] = useSearchParams()
  const urlQuery = params.get('q') ?? ''
  const [query, setQuery] = useState(urlQuery)
  const [syncedQuery, setSyncedQuery] = useState(urlQuery)
  const inputRef = useRef<HTMLInputElement>(null)
  useSlashFocus(inputRef)

  // URL เปลี่ยนจากที่อื่น (เช่น ปุ่มย้อนกลับ) ให้ช่องค้นหาแสดงค่าตาม URL
  if (urlQuery !== syncedQuery) {
    setSyncedQuery(urlQuery)
    if (query.trim() !== urlQuery) setQuery(urlQuery)
  }

  useEffect(() => {
    if (query.trim() === urlQuery) return
    const timer = setTimeout(() => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          if (query.trim()) next.set('q', query.trim())
          else next.delete('q')
          return next
        },
        { replace: true }
      )
    }, 250)
    return () => clearTimeout(timer)
  }, [query, urlQuery, setParams])

  const openIntake = () =>
    setParams((prev) => {
      const next = new URLSearchParams(prev)
      next.set('new', '1')
      return next
    })

  return (
    <header className="flex items-center gap-4 border-b border-line bg-surface px-8 py-3">
      <div
        role="search"
        className="flex max-w-[480px] flex-1 items-center gap-2 rounded-sm border border-line-strong bg-paper px-3 py-1.5 focus-within:ring-3 focus-within:ring-brand/35"
      >
        <Search aria-hidden="true" className="size-4 shrink-0 text-ink-2" />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label="ค้นหา Ticket"
          placeholder="ค้นหาเลข Ticket, เรื่อง, ลูกค้า หรือเลขสัญญา"
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-3 focus-visible:ring-0"
        />
        <kbd className="rounded-sm border border-line-strong bg-surface px-1.5 font-sans text-xs text-ink-2">
          /
        </kbd>
      </div>
      <button
        type="button"
        onClick={openIntake}
        className="inline-flex items-center gap-1.5 rounded-sm border border-brand bg-brand px-3.5 py-1.5 font-medium text-surface hover:bg-brand-hover"
      >
        <Plus aria-hidden="true" className="size-4" />
        รับแจ้งเหตุ
      </button>
    </header>
  )
}

export const AppLayout = () => (
  <div className="grid min-h-screen grid-cols-[232px_1fr]">
    <aside className="flex flex-col gap-6 bg-ink px-3 py-5">
      <div className="flex items-center gap-2 px-3 text-lg font-semibold text-surface">
        <span aria-hidden="true" className="size-5 rounded-full border-3 border-surface" />
        NovaDesk
      </div>
      <nav aria-label="เมนูหลัก">
        <ul className="grid gap-1">
          {navItems.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <NavLink
                to={to}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-md px-3 py-2 text-nav-text hover:bg-surface/5 ${
                    isActive ? 'bg-surface/10 font-semibold text-surface' : ''
                  }`
                }
              >
                <Icon aria-hidden="true" className="size-4" />
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </aside>
    <div className="flex min-w-0 flex-col">
      <TopBar />
      <main className="min-w-0 px-8 pt-6 pb-8">
        <Outlet />
      </main>
    </div>
  </div>
)
