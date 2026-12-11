import { ChevronDown, ChevronUp, User } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import type { EngineerSuggestion } from '../lib/api'
import { formatDuration, TEAM_LABELS } from '../lib/format'

type Props = {
  items: EngineerSuggestion[]
  customerName: string
  selectedId: string | null
  onSelect: (engineerId: string | null) => void
}

// งานที่ช่างทำอยู่หรือที่อยู่ปัจจุบัน (API แนะนำช่างบอกได้เฉพาะสถานะ และว่าอยู่กับลูกค้ารายเดียวกันหรือไม่)
const whereabouts = ({ engineer, sameCustomer }: EngineerSuggestion, customerName: string) => {
  const team = TEAM_LABELS[engineer.team]
  switch (engineer.status) {
    case 'en_route':
      return sameCustomer ? `กำลังไป ${customerName}` : `กำลังเดินทางไปงานอื่น · ${team}`
    case 'onsite':
      return sameCustomer ? `อยู่ที่ ${customerName}` : `อยู่ที่หน้างานอื่น · ${team}`
    case 'busy':
      return `กำลังทำงานอื่น · ${team}`
    default:
      return `ว่าง · ${team}`
  }
}

const Avatar = ({ initials }: { initials: string }) => (
  <span className="inline-grid size-6.5 shrink-0 place-items-center rounded-full bg-avatar text-2xs font-semibold text-ink">
    {initials}
  </span>
)

/**
 * ตัวเลือกช่าง: role="listbox" ตาม WAI-ARIA (design.md หัวข้อ 8)
 * Tab เข้า Listbox เป็นจุดหยุดเดียว, ↑ ↓ Home End เลื่อน, Enter หรือ Space เลือก, Esc ปิดรายการ
 */
export const EngineerPicker = ({ items, customerName, selectedId, onSelect }: Props) => {
  const listId = useId()
  const [open, setOpen] = useState(true)
  const [active, setActive] = useState(-1)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const selected = items.find((item) => item.engineer.id === selectedId) ?? null
  const optionId = (index: number) => `${listId}-option-${index}`

  useEffect(() => {
    if (active < 0) return
    document.getElementById(`${listId}-option-${active}`)?.scrollIntoView({ block: 'nearest' })
  }, [active, listId])

  const openList = () => {
    setOpen(true)
    requestAnimationFrame(() => listRef.current?.focus())
  }

  const close = () => {
    setOpen(false)
    setActive(-1)
    triggerRef.current?.focus()
  }

  const onListKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const last = items.length - 1
    const moves: Record<string, () => number> = {
      ArrowDown: () => Math.min(active + 1, last),
      ArrowUp: () => Math.max(active - 1, 0),
      Home: () => 0,
      End: () => last
    }
    const move = moves[event.key]
    if (move) {
      event.preventDefault()
      setActive(move())
      return
    }
    if ((event.key === 'Enter' || event.key === ' ') && active >= 0) {
      event.preventDefault()
      onSelect(items[active]?.engineer.id ?? null)
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    }
  }

  const Chevron = open ? ChevronUp : ChevronDown

  return (
    <div>
      <div id={`${listId}-label`} className="mb-1 text-sm text-ink-2">
        ช่างผู้รับผิดชอบ
      </div>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-labelledby={`${listId}-label ${listId}-value`}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault()
            openList()
          }
        }}
        className={`flex w-full items-center justify-between rounded-sm border bg-surface px-2.5 py-1 ${open ? 'border-brand ring-3 ring-brand/35' : 'border-line-strong'}`}
      >
        <span id={`${listId}-value`} className="inline-flex items-center gap-2">
          {selected ? (
            <>
              <Avatar initials={selected.engineer.initials} />
              {selected.engineer.name}
            </>
          ) : (
            <>
              <span className="inline-grid size-6.5 shrink-0 place-items-center rounded-full border-[1.5px] border-dashed border-line-strong text-ink-3">
                <User aria-hidden="true" className="size-3.5" />
              </span>
              ยังไม่มีช่าง
            </>
          )}
        </span>
        <Chevron aria-hidden="true" className="size-4 shrink-0 text-ink-2" />
      </button>

      {open && items.length === 0 ? (
        <p className="mt-2 rounded-md border border-line-strong bg-surface px-3 py-2 text-sm">
          ไม่มีช่างที่เข้างานอยู่ตอนนี้ แจ้งหัวหน้าทีมเพื่อเรียกช่างเพิ่ม
        </p>
      ) : open ? (
        <div className="mt-2 rounded-md border border-line-strong bg-surface">
          <div className="px-3 pt-2 text-xs text-ink-2">เรียงตามเวลาเดินทางถึงหน้างานโดยประมาณ</div>
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label="เลือกช่าง"
            tabIndex={0}
            aria-activedescendant={active >= 0 ? optionId(active) : undefined}
            onKeyDown={onListKeyDown}
            className="m-0 max-h-72 list-none overflow-y-auto p-1"
          >
            {items.map((item, index) => {
              const isSelected = item.engineer.id === selectedId
              return (
                <li
                  key={item.engineer.id}
                  id={optionId(index)}
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    setActive(index)
                    onSelect(item.engineer.id)
                  }}
                  className={`grid cursor-pointer grid-cols-[26px_1fr_auto] items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-row-hover ${isSelected ? 'bg-brand-soft hover:bg-brand-soft' : ''} ${index === active ? 'outline-2 -outline-offset-2 outline-brand' : ''}`}
                >
                  <Avatar initials={item.engineer.initials} />
                  <span>
                    {item.engineer.name}
                    <small className="block text-xs leading-snug text-ink-2">
                      {whereabouts(item, customerName)}
                    </small>
                  </span>
                  <span
                    className={`text-right text-sm leading-tight font-semibold ${item.fitsSla ? 'text-ink' : 'text-sla-breach'}`}
                  >
                    {formatDuration(item.etaMinutes)}
                    <small
                      className={`block text-xs font-medium ${item.fitsSla ? 'text-ink-2' : 'text-sla-breach'}`}
                    >
                      {item.fitsSla ? 'ทัน SLA' : `ไม่ทัน ${formatDuration(item.lateByMinutes)}`}
                    </small>
                  </span>
                </li>
              )
            })}
          </ul>
          <div className="border-t border-line px-3 py-2 text-xs text-ink-2">
            กด Enter เพื่อเลือก, Esc เพื่อปิด
          </div>
        </div>
      ) : null}
    </div>
  )
}
