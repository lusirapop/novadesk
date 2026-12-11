import { Bell, ChevronDown, FileText } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { EngineerAvatar } from '../components/EngineerAvatar'
import { SlaFuse } from '../components/SlaFuse'
import { TierBadge } from '../components/TicketBadges'
import { Toast } from '../components/Toast'
import {
  ApiError,
  getJson,
  patchJson,
  type AppNotification,
  type ContractTier,
  type NotificationRule,
  type SlaSummary,
  type TicketListItem
} from '../lib/api'
import { formatDuration, formatTime, SERVICE_HOURS, TIER_LABELS } from '../lib/format'

// หน้า "SLA วันนี้" ตาม docs/design/mockups/png/03-sla-dashboard.png และ design.md หัวข้อ 6
// ข้อมูลอัปเดตทุก 1 นาที (โหลดใหม่จาก API) ตัวตรวจ SLA เรียกผ่าน POST /api/sla/check

const REFRESH_MS = 60_000
const TIERS: ContractTier[] = ['premium', 'standard', 'basic']

// ตาราง SLA ตามระดับสัญญา (design.md หัวข้อ 5) ข้อความเดียวกับ formatTarget ของ API
const SLA_TABLE: Record<ContractTier, { ack: string; onsite: string; resolve: string }> = {
  premium: { ack: '15 นาที', onsite: '2 ชม.', resolve: '6 ชม.' },
  standard: { ack: '30 นาที', onsite: '4 ชม. ทำการ', resolve: '1 วันทำการ' },
  basic: { ack: '2 ชม. ทำการ', onsite: '1 วันทำการ', resolve: '3 วันทำการ' }
}

type Data = {
  summary: SlaSummary
  attention: TicketListItem[]
  rules: NotificationRule[]
  notifications: { items: AppNotification[]; unread: number }
  loadedAt: Date
}

type State =
  { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: Data }

const Panel = ({
  title,
  aside,
  children
}: {
  title: ReactNode
  aside?: ReactNode
  children: ReactNode
}) => (
  <section className="rounded-md border border-line bg-surface">
    <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
      <h2 className="flex items-center gap-1.5 text-base font-semibold">{title}</h2>
      {aside}
    </div>
    {children}
  </section>
)

const StatCard = ({
  title,
  value,
  valueClass = '',
  note,
  children
}: {
  title: string
  value: ReactNode
  valueClass?: string
  note?: string
  children?: ReactNode
}) => (
  <div className="rounded-md border border-line bg-surface p-4">
    <h2 className="text-sm font-medium text-ink-2">{title}</h2>
    <div className={`mt-1 text-2xl font-semibold tabular-nums ${valueClass}`}>{value}</div>
    {note ? <p className="mt-1 text-sm text-ink-2">{note}</p> : null}
    {children}
  </div>
)

const SummaryRow = ({ summary }: { summary: SlaSummary }) => {
  const { compliance30d, breachNow, breachWithinHour, paused } = summary
  return (
    <section className="mb-6 grid grid-cols-4 gap-4" aria-label="สรุป SLA">
      <StatCard
        title="ทำได้ตาม SLA (30 วัน)"
        value={
          <>
            {compliance30d.percent}%
            <small className="ml-1 text-base font-medium text-ink-2">
              เป้าหมาย {compliance30d.target}%
            </small>
          </>
        }
      >
        <div className="relative mt-2 h-1.5 rounded-full bg-line" aria-hidden="true">
          <span
            className="absolute inset-y-0 left-0 rounded-full bg-ink"
            style={{ width: `${compliance30d.percent}%` }}
          />
          <i
            className="absolute -top-1 -bottom-1 w-0.5 bg-ink"
            style={{ left: `${compliance30d.target}%` }}
          />
        </div>
      </StatCard>
      <StatCard
        title="เกิน SLA ตอนนี้"
        value={
          <>
            {breachNow.count}
            <small className="ml-1 text-base font-medium text-ink-2">Ticket</small>
          </>
        }
        valueClass={breachNow.count > 0 ? 'text-sla-breach' : ''}
        note={
          breachNow.count > 0
            ? `เกินนานที่สุด ${formatDuration(breachNow.longestMinutes)}`
            : 'ไม่มี Ticket ที่เกิน SLA'
        }
      />
      <StatCard
        title="จะเกินภายใน 1 ชม."
        value={
          <>
            {breachWithinHour.count}
            <small className="ml-1 text-base font-medium text-ink-2">Ticket</small>
          </>
        }
        valueClass={breachWithinHour.count > 0 ? 'text-sla-risk' : ''}
        note={
          breachWithinHour.unassigned > 0
            ? `ยังไม่มีช่าง ${breachWithinHour.unassigned} รายการ`
            : 'มีช่างครบทุกรายการ'
        }
      />
      <StatCard
        title="หยุดนับ (รอลูกค้า)"
        value={
          <>
            {paused.count}
            <small className="ml-1 text-base font-medium text-ink-2">Ticket</small>
          </>
        }
        note={
          paused.count > 0 && paused.longestMinutes > 0
            ? `นานที่สุด ${formatDuration(paused.longestMinutes)}`
            : paused.count > 0
              ? 'รอลูกค้าอยู่'
              : 'ไม่มี Ticket ที่รอลูกค้า'
        }
      />
    </section>
  )
}

const AttentionPanel = ({ items }: { items: TicketListItem[] }) => (
  <Panel
    title="ต้องจัดการก่อน"
    aside={
      <Link to="/tickets" className="text-brand hover:underline">
        ดูในคิวงาน
      </Link>
    }
  >
    {items.length === 0 ? (
      <p className="px-4 py-6 text-ink-2">
        ไม่มี Ticket ที่ใกล้เกิน SLA{' '}
        <Link to="/tickets" className="text-brand hover:underline">
          ดูงานที่ยังไม่มีช่าง
        </Link>
      </p>
    ) : (
      <ul className="m-0 list-none p-0">
        {items.map((item) => (
          <li
            key={item.code}
            className="grid grid-cols-[64px_minmax(0,1fr)_76px_92px_272px] items-center gap-3 border-b border-line px-4 py-3 last:border-b-0"
          >
            <span className="text-sm whitespace-nowrap text-ink-2">{item.code}</span>
            <span>
              <Link to={`/tickets/${item.code}`} className="block font-medium hover:underline">
                {item.title}
              </Link>
              <span className="text-sm text-ink-2">
                {item.customer.name}, P{item.priority}
              </span>
            </span>
            <span className="justify-self-start">
              <TierBadge tier={item.contract.tier} label={item.contract.tierLabel} />
            </span>
            <EngineerAvatar
              engineer={
                item.engineer
                  ? {
                      name: item.engineer.name.split(' ')[0] ?? '',
                      initials: item.engineer.initials
                    }
                  : null
              }
              ticketCode={item.code}
            />
            <SlaFuse
              state={item.sla.state}
              usedPercent={item.sla.usedPercent}
              label={item.sla.label}
              target={item.sla.target}
            />
          </li>
        ))}
      </ul>
    )}
  </Panel>
)

const TierTable = () => (
  <Panel title="SLA ตามระดับสัญญา">
    <table className="w-full border-collapse text-sm">
      <thead>
        <tr>
          {['สัญญา', 'ตอบรับ', 'ถึงหน้างาน', 'แก้ไขเสร็จ'].map((heading) => (
            <th
              key={heading}
              scope="col"
              className="border-b border-line px-4 py-1.5 text-left font-medium text-ink-2"
            >
              {heading}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {TIERS.map((tier) => (
          <tr key={tier}>
            <th
              scope="row"
              className="border-b border-line px-4 py-1.5 text-left align-top font-normal"
            >
              <TierBadge tier={tier} label={TIER_LABELS[tier]} />
              <small className="block text-xs text-ink-2">{SERVICE_HOURS[tier]}</small>
            </th>
            <td className="border-b border-line px-4 py-1.5 align-top">{SLA_TABLE[tier].ack}</td>
            <td className="border-b border-line px-4 py-1.5 align-top">{SLA_TABLE[tier].onsite}</td>
            <td className="border-b border-line px-4 py-1.5 align-top">
              {SLA_TABLE[tier].resolve}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
    <p className="px-4 py-2 text-sm text-ink-2">
      คำขอบริการ (P4) ทุกสัญญา: แก้ไขเสร็จภายใน 3 วันทำการ ไม่มีขั้นถึงหน้างาน
    </p>
  </Panel>
)

const BreachByCustomer = ({ rows }: { rows: SlaSummary['breachByCustomer30d'] }) => {
  const max = Math.max(1, ...rows.map((row) => row.count))
  return (
    <Panel title="เกิน SLA แยกตามลูกค้า (30 วัน)">
      {rows.length === 0 ? (
        <p className="p-4 text-ink-2">ไม่มี Ticket ที่เกิน SLA ใน 30 วันที่ผ่านมา</p>
      ) : (
        <ul className="m-0 grid list-none gap-3 p-4">
          {rows.map((row) => (
            <li
              key={row.customerId}
              className="grid grid-cols-[140px_1fr_28px] items-center gap-2 text-sm"
            >
              <span>{row.name}</span>
              <span className="h-2.5 rounded-xs bg-paper" aria-hidden="true">
                <span
                  className="block h-full rounded-xs bg-ink-2"
                  style={{ width: `${(row.count / max) * 100}%` }}
                />
              </span>
              <b className="text-right font-semibold">
                {row.count}
                <span className="sr-only"> Ticket</span>
              </b>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

const RuleSwitch = ({
  rule,
  busy,
  onToggle
}: {
  rule: NotificationRule
  busy: boolean
  onToggle: (rule: NotificationRule) => void
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={rule.enabled}
    aria-label={rule.name}
    disabled={busy}
    onClick={() => onToggle(rule)}
    className={`relative mt-1 h-5 w-8.5 shrink-0 rounded-full disabled:opacity-60 ${rule.enabled ? 'bg-brand' : 'bg-line-strong'}`}
  >
    <span
      className={`absolute top-0.5 size-4 rounded-full bg-surface ${rule.enabled ? 'left-4' : 'left-0.5'}`}
    />
  </button>
)

const NotificationPanel = ({
  rules,
  notifications,
  busyId,
  onToggle
}: {
  rules: NotificationRule[]
  notifications: Data['notifications']
  busyId: string | null
  onToggle: (rule: NotificationRule) => void
}) => (
  <Panel
    title={
      <>
        <Bell aria-hidden="true" className="size-4" />
        การแจ้งเตือน
        {notifications.unread > 0 ? (
          <span className="rounded-full bg-brand px-1.5 text-xs font-semibold text-surface">
            {notifications.unread}
            <span className="sr-only"> รายการที่ยังไม่อ่าน</span>
          </span>
        ) : null}
      </>
    }
  >
    <ul className="m-0 list-none p-0">
      {rules.map((rule) => (
        <li
          key={rule.id}
          className="grid grid-cols-[1fr_auto] gap-3 border-b border-line px-4 py-3 last:border-b-0"
        >
          <div>
            <strong className="block font-medium">{rule.name}</strong>
            <span className="block text-sm text-ink-2">{rule.description}</span>
          </div>
          <RuleSwitch rule={rule} busy={busyId === rule.id} onToggle={onToggle} />
        </li>
      ))}
    </ul>
    {notifications.items.length > 0 ? (
      <div className="border-t border-line px-4 py-3">
        <h3 className="mb-1 text-sm font-medium text-ink-2">ล่าสุด</h3>
        <ul className="m-0 grid list-none gap-1 p-0 text-sm">
          {notifications.items.slice(0, 5).map((n) => (
            <li key={n.id} className="flex justify-between gap-3">
              <Link to={`/tickets/${n.ticketCode}`} className="hover:underline">
                {n.message}
              </Link>
              <span className="shrink-0 text-ink-2 tabular-nums">{formatTime(n.createdAt)}</span>
            </li>
          ))}
        </ul>
      </div>
    ) : null}
  </Panel>
)

const loadData = async (tier: string, signal?: AbortSignal): Promise<Data> => {
  const query = tier ? `?tier=${tier}` : ''
  const [summary, attention, rules, notifications] = await Promise.all([
    getJson<SlaSummary>(`/api/sla/summary${query}`, signal),
    getJson<{ items: TicketListItem[] }>(`/api/sla/attention${query}`, signal),
    getJson<{ items: NotificationRule[] }>('/api/notification-rules', signal),
    getJson<Data['notifications']>('/api/notifications', signal)
  ])
  return {
    summary,
    attention: attention.items,
    rules: rules.items,
    notifications,
    loadedAt: new Date()
  }
}

export const SlaDashboardPage = () => {
  const [tier, setTier] = useState('')
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [busyId, setBusyId] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  const refresh = useCallback(
    (signal?: AbortSignal) =>
      loadData(tier, signal)
        .then((data) => setState({ kind: 'ready', data }))
        .catch((error: unknown) => {
          if (signal?.aborted) return
          setState({
            kind: 'error',
            message:
              error instanceof Error ? error.message : 'โหลดข้อมูล SLA ไม่สำเร็จ ลองโหลดหน้าใหม่อีกครั้ง'
          })
        }),
    [tier]
  )

  useEffect(() => {
    const controller = new AbortController()
    void refresh(controller.signal)
    const timer = setInterval(() => void refresh(controller.signal), REFRESH_MS)
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  }, [refresh])

  const toggleRule = async (rule: NotificationRule) => {
    setBusyId(rule.id)
    try {
      const updated = await patchJson<NotificationRule>(`/api/notification-rules/${rule.id}`, {
        enabled: !rule.enabled
      })
      setState((prev) =>
        prev.kind === 'ready'
          ? {
              kind: 'ready',
              data: {
                ...prev.data,
                rules: prev.data.rules.map((r) => (r.id === updated.id ? updated : r))
              }
            }
          : prev
      )
      setToast(`${updated.enabled ? 'เปิด' : 'ปิด'}กฎ "${updated.name}" แล้ว`)
    } catch (error) {
      setToast(error instanceof ApiError ? error.message : 'บันทึกกฎไม่สำเร็จ ตรวจการเชื่อมต่อแล้วลองอีกครั้ง')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <>
      <div className="mb-4 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">SLA วันนี้</h1>
          <p className="mt-0.5 text-sm text-ink-2">
            {tier ? `ลูกค้าสัญญา ${TIER_LABELS[tier as ContractTier]}` : 'ลูกค้าทุกสัญญา'}
            {state.kind === 'ready'
              ? ` ข้อมูล ณ ${formatTime(state.data.loadedAt.toISOString())} อัปเดตทุก 1 นาที`
              : ''}
          </p>
        </div>
        <div className="flex gap-2">
          <span className="relative inline-flex">
            <select
              aria-label="สัญญา"
              value={tier}
              onChange={(event) => setTier(event.target.value)}
              className="field-sizing-content appearance-none rounded-sm border border-line-strong bg-surface py-1.5 pr-8 pl-3.5 font-medium hover:bg-paper"
            >
              <option value="">สัญญา: ทั้งหมด</option>
              {TIERS.map((t) => (
                <option key={t} value={t}>
                  สัญญา: {TIER_LABELS[t]}
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-ink-2"
            />
          </span>
          <button
            type="button"
            disabled
            title="ยังไม่เปิดใช้ในรอบนี้"
            className="inline-flex items-center gap-1.5 rounded-sm border border-line-strong bg-surface px-3.5 py-1.5 font-medium text-ink disabled:text-ink-2"
          >
            <FileText aria-hidden="true" className="size-4" />
            ออกรายงาน SLA ประจำเดือน
          </button>
        </div>
      </div>

      {state.kind === 'loading' ? (
        <p className="text-ink-2">กำลังโหลดข้อมูล SLA…</p>
      ) : state.kind === 'error' ? (
        <p role="alert" className="rounded-md border border-line bg-surface p-4">
          {state.message}
        </p>
      ) : (
        <>
          <SummaryRow summary={state.data.summary} />
          <div className="grid grid-cols-[minmax(0,1fr)_364px] items-start gap-6">
            <div className="grid gap-4">
              <AttentionPanel items={state.data.attention} />
              <TierTable />
            </div>
            <div className="grid gap-4">
              <BreachByCustomer rows={state.data.summary.breachByCustomer30d} />
              <NotificationPanel
                rules={state.data.rules}
                notifications={state.data.notifications}
                busyId={busyId}
                onToggle={(rule) => void toggleRule(rule)}
              />
            </div>
          </div>
        </>
      )}
      {toast ? <Toast message={toast} onDone={() => setToast(null)} /> : null}
    </>
  )
}
