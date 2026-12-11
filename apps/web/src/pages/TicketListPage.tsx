import { ChevronDown, Search } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { EngineerAvatar } from '../components/EngineerAvatar'
import { SlaFuse } from '../components/SlaFuse'
import { PriorityBars, StatusLabel, TierBadge } from '../components/TicketBadges'
import { TicketIntakeDialog } from '../components/TicketIntakeDialog'
import {
  getJson,
  type Contract,
  type CreatedTicket,
  type Customer,
  type SlaState,
  type TicketListItem
} from '../lib/api'

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; items: TicketListItem[] }

// เส้นสีด้านซ้ายของแถวตามสถานะ SLA (ใช้สี SLA เฉพาะเกินและใกล้เกิน ตาม Mockup)
const ROW_SLA_LINE: Record<SlaState, string> = {
  breach: 'shadow-[inset_3px_0_0_var(--color-sla-breach)]',
  risk: 'shadow-[inset_3px_0_0_var(--color-sla-risk)]',
  ok: '',
  paused: ''
}

const FilterSelect = ({
  label,
  value,
  onChange,
  children
}: {
  label: string
  value: string
  onChange: (value: string) => void
  children: ReactNode
}) => (
  <span className="relative inline-flex">
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="field-sizing-content appearance-none rounded-sm border border-line-strong bg-surface py-1 pr-7 pl-2.5 text-sm hover:bg-paper"
    >
      {children}
    </select>
    <ChevronDown
      aria-hidden="true"
      className="pointer-events-none absolute top-1/2 right-2 size-3.5 -translate-y-1/2 text-ink-2"
    />
  </span>
)

// หน้าคิวงาน: ค้นหา (?q=), ตัวกรองลูกค้าและสัญญา, ฟอร์มรับแจ้งเหตุ (?new=1)
export const TicketListPage = () => {
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const customerId = params.get('customerId') ?? ''
  const contractId = params.get('contractId') ?? ''
  const intakeOpen = params.get('new') === '1'

  const [state, setState] = useState<State>({ kind: 'loading' })
  const [customers, setCustomers] = useState<Customer[]>([])
  const [contracts, setContracts] = useState<Contract[]>([])
  const [reload, setReload] = useState(0)
  const [notice, setNotice] = useState('')

  const updateParams = (changes: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value)
          else next.delete(key)
        }
        return next
      },
      { replace: true }
    )

  useEffect(() => {
    const controller = new AbortController()
    getJson<{ items: Customer[] }>('/api/customers', controller.signal)
      .then((data) => setCustomers(data.items))
      .catch(() => undefined)
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const query = customerId ? `?customerId=${encodeURIComponent(customerId)}` : ''
    getJson<{ items: Contract[] }>(`/api/contracts${query}`, controller.signal)
      .then((data) => setContracts(data.items))
      .catch(() => undefined)
    return () => controller.abort()
  }, [customerId])

  useEffect(() => {
    const controller = new AbortController()
    const search = new URLSearchParams()
    if (q) search.set('q', q)
    if (customerId) search.set('customerId', customerId)
    getJson<{ items: TicketListItem[] }>(`/api/tickets?${search}`, controller.signal)
      .then((data) => setState({ kind: 'ready', items: data.items }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        const message = error instanceof Error ? error.message : 'โหลดรายการ Ticket ไม่สำเร็จ'
        setState({ kind: 'error', message })
      })
    return () => controller.abort()
  }, [q, customerId, reload])

  // API ยังไม่มีตัวกรองตามสัญญา จึงกรองสัญญาที่ฝั่งหน้าเว็บ
  const items = useMemo(
    () =>
      state.kind === 'ready'
        ? state.items.filter((ticket) => !contractId || ticket.contract.id === contractId)
        : [],
    [state, contractId]
  )
  const contractCount = new Set(items.map((ticket) => ticket.contract.id)).size

  const onCreated = (ticket: CreatedTicket) => {
    updateParams({ new: null })
    setNotice(`รับแจ้งเหตุ ${ticket.code} แล้ว`)
    setReload((value) => value + 1)
  }

  return (
    <section>
      <header className="mb-4">
        <h1 className="text-xl font-semibold">คิวงาน</h1>
        <p className="mt-0.5 text-sm text-ink-2">
          {state.kind === 'ready'
            ? `Ticket ที่ยังไม่ปิด ${items.length} รายการ จากลูกค้า ${contractCount} สัญญา เรียงตามเวลาที่เหลือของ SLA ขั้นถัดไป`
            : 'Ticket ที่ยังไม่ปิด เรียงตามเวลาที่เหลือของ SLA ขั้นถัดไป'}
        </p>
      </header>

      <p
        role="status"
        className={notice ? 'mb-3 rounded-sm border border-line bg-surface px-3 py-2' : 'sr-only'}
      >
        {notice}
      </p>

      <div className="mb-3 flex items-center gap-2">
        <FilterSelect
          label="กรองตามลูกค้า"
          value={customerId}
          onChange={(value) => updateParams({ customerId: value, contractId: null })}
        >
          <option value="">ลูกค้า: ทั้งหมด</option>
          {customers.map((customer) => (
            <option key={customer.id} value={customer.id}>
              ลูกค้า: {customer.name}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          label="กรองตามสัญญา"
          value={contractId}
          onChange={(value) => updateParams({ contractId: value })}
        >
          <option value="">สัญญา: ทั้งหมด</option>
          {contracts.map((contract) => (
            <option key={contract.id} value={contract.id}>
              สัญญา: {contract.number}
            </option>
          ))}
        </FilterSelect>
        <span className="ml-auto text-sm text-ink-2">เรียงตาม: เวลาที่เหลือของ SLA (น้อยไปมาก)</span>
      </div>

      {state.kind === 'loading' && <p className="text-ink-2">กำลังโหลดรายการ Ticket...</p>}

      {state.kind === 'error' && (
        <p role="alert" className="rounded-md border border-line bg-surface px-4 py-3">
          {state.message} ตรวจว่า API ทำงานอยู่ (npm run dev) แล้วโหลดหน้านี้อีกครั้ง
        </p>
      )}

      {state.kind === 'ready' && (
        <div className="overflow-hidden rounded-md border border-line bg-surface">
          <table className="w-full border-collapse text-left">
            <thead className="text-sm text-ink-2">
              <tr>
                <th className="w-[84px] border-b border-line px-3 py-2 font-medium">Ticket</th>
                <th className="border-b border-line px-3 py-2 font-medium">เรื่องและลูกค้า</th>
                <th className="w-[86px] border-b border-line px-3 py-2 font-medium">สัญญา</th>
                <th className="w-[76px] border-b border-line px-3 py-2 font-medium">ระดับ</th>
                <th className="w-[150px] border-b border-line px-3 py-2 font-medium">สถานะ</th>
                <th className="w-[150px] border-b border-line px-3 py-2 font-medium">ช่าง</th>
                <th className="w-[226px] border-b border-line px-3 py-2 font-medium">SLA ขั้นถัดไป</th>
              </tr>
            </thead>
            <tbody>
              {items.map((ticket) => (
                <tr
                  key={ticket.id}
                  className={`border-b border-line hover:bg-row-hover ${ROW_SLA_LINE[ticket.sla.state]}`}
                >
                  <td className="px-3 py-3 text-sm whitespace-nowrap text-ink-2">{ticket.code}</td>
                  <td className="px-3 py-3">
                    <Link to={`/tickets/${ticket.code}`} className="font-medium hover:underline">
                      {ticket.title}
                    </Link>
                    <div className="text-sm text-ink-2">{ticket.customer.name}</div>
                  </td>
                  <td className="px-3 py-3">
                    <TierBadge tier={ticket.contract.tier} label={ticket.contract.tierLabel} />
                  </td>
                  <td className="px-3 py-3">
                    <PriorityBars level={ticket.priority} />
                  </td>
                  <td className="px-3 py-3">
                    <StatusLabel status={ticket.status} label={ticket.statusLabel} />
                  </td>
                  <td className="px-3 py-3">
                    <EngineerAvatar engineer={ticket.engineer} ticketCode={ticket.code} />
                  </td>
                  <td className="px-3 py-3">
                    <SlaFuse
                      state={ticket.sla.state}
                      usedPercent={ticket.sla.usedPercent}
                      label={ticket.sla.label}
                      target={ticket.sla.target}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {items.length === 0 ? (
            <div className="grid justify-items-center gap-2 px-3 py-8 text-center">
              <Search aria-hidden="true" className="size-6 text-ink-2" />
              <p className="font-medium">
                {q ? `ไม่พบ Ticket ที่ตรงกับ "${q}"` : 'ไม่มี Ticket ที่ตรงกับตัวกรองนี้'}
              </p>
              <p className="text-sm text-ink-2">
                ลองค้นด้วยเลข Ticket, ชื่อลูกค้า หรือเลขสัญญา เช่น MA-2569
              </p>
              <button
                type="button"
                onClick={() => updateParams({ q: null, customerId: null, contractId: null })}
                className="mt-1 rounded-sm border border-line-strong bg-surface px-3 py-1 text-sm hover:bg-paper"
              >
                ล้างคำค้นและตัวกรอง
              </button>
            </div>
          ) : (
            <div className="px-3 py-2 text-sm text-ink-2">แสดง {items.length} รายการ</div>
          )}
        </div>
      )}

      {intakeOpen && (
        <TicketIntakeDialog
          customers={customers}
          onClose={() => updateParams({ new: null })}
          onCreated={onCreated}
        />
      )}
    </section>
  )
}
