import { Building2, Calendar, FileText, MapPin, Phone, Truck, type LucideIcon } from 'lucide-react'
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { EngineerAvatar } from '../components/EngineerAvatar'
import { EngineerPicker } from '../components/EngineerPicker'
import { SlaSteps } from '../components/SlaSteps'
import { PriorityBars, TierBadge } from '../components/TicketBadges'
import { Toast } from '../components/Toast'
import {
  ApiError,
  getJson,
  postJson,
  type Dispatch,
  type EngineerSuggestions,
  type SlaState,
  type TicketDetail,
  type TicketEvent
} from '../lib/api'
import {
  bangkokDateKey,
  CHANNEL_LABELS,
  firstNameOf,
  formatDateTime,
  formatDuration,
  formatThaiDate,
  initialsOf,
  SERVICE_HOURS,
  TEAM_LABELS,
  TIER_LABELS
} from '../lib/format'

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; ticket: TicketDetail; now: Date }

const errorMessage = (error: unknown, fallback: string) =>
  error instanceof ApiError ? error.message : fallback

const SLA_TEXT: Record<SlaState, string> = {
  ok: 'text-sla-ok',
  risk: 'text-sla-risk',
  breach: 'text-sla-breach',
  paused: 'text-ink-2'
}

const Panel = ({
  title,
  aside,
  children
}: {
  title: string
  aside?: string
  children: ReactNode
}) => (
  <section className="rounded-md border border-line bg-surface" aria-label={title}>
    <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
      <h2 className="text-base font-semibold">{title}</h2>
      {aside ? <span className="text-sm text-ink-2">{aside}</span> : null}
    </div>
    {children}
  </section>
)

const Paragraphs = ({ text }: { text: string }) =>
  text.split('\n').map((line, index) => (
    <p key={index} className="mb-2 max-w-[68ch] last:mb-0">
      {line}
    </p>
  ))

// ประวัติการสนทนา: บันทึกภายในพื้นสีครีม เหตุการณ์ของระบบเป็นบรรทัดเล็กไม่มีกรอบ
const EventItem = ({ event, now }: { event: TicketEvent; now: Date }) => {
  if (event.kind === 'system') {
    return (
      <div className="pl-9.5 text-sm text-ink-2">
        {event.body}{' '}
        <span className="whitespace-nowrap">({formatDateTime(event.createdAt, now)})</span>
      </div>
    )
  }
  const isNote = event.kind === 'internal_note'
  return (
    <article className="grid grid-cols-[26px_1fr] gap-3">
      <span className="inline-grid size-6.5 shrink-0 place-items-center rounded-full bg-avatar text-2xs font-semibold text-ink">
        {initialsOf(event.author)}
      </span>
      <div
        className={`rounded-md border px-4 py-3 ${isNote ? 'border-note-line bg-note' : 'border-line bg-surface'}`}
      >
        <div className="mb-1 flex justify-between gap-3 text-sm text-ink-2">
          <b className="font-semibold text-ink">
            {event.author}
            {isNote ? ' (บันทึกภายใน)' : ''}
          </b>
          <span>{formatDateTime(event.createdAt, now)}</span>
        </div>
        <Paragraphs text={event.body} />
      </div>
    </article>
  )
}

const NextSlaPanel = ({ ticket, now }: { ticket: TicketDetail; now: Date }) => {
  const { steps, currentIndex } = ticket.slaSteps
  const step = steps[currentIndex]
  // หยุดนับ (รอลูกค้า): ไม่แสดงเวลาครบกำหนด แสดงเหตุผลแทน (design.md หัวข้อ 5)
  const paused = ticket.sla.state === 'paused'
  if (!step || step.targetMinutes === null || (!paused && !step.dueAt)) {
    return (
      <Panel title="SLA ขั้นถัดไป">
        <p className="p-4 text-ink-2">{ticket.sla.label}</p>
      </Panel>
    )
  }
  return (
    <Panel
      title="SLA ขั้นถัดไป"
      aside={`${step.name}ภายใน ${formatDuration(step.targetMinutes, step.businessTime)}`}
    >
      <div className="p-4">
        <p className={`mb-2 text-lg font-semibold ${SLA_TEXT[ticket.sla.state]}`}>
          {paused ? `${step.name} หยุดนับ` : ticket.sla.label}
        </p>
        <div
          className="fuse"
          data-state={ticket.sla.state}
          style={{ '--used': ticket.sla.usedPercent } as CSSProperties}
        >
          <div className="fuse-track">
            <div className="fuse-fill" />
          </div>
          <div className="fuse-label">
            <span>รับแจ้ง {formatDateTime(ticket.reportedAt, now)}</span>
            <span>
              {paused || !step.dueAt
                ? ticket.sla.target
                : `ครบกำหนด ${formatDateTime(step.dueAt, now)}`}
            </span>
          </div>
        </div>
      </div>
    </Panel>
  )
}

type DispatchPanelProps = {
  ticket: TicketDetail
  onDispatched: (engineerName: string) => void
}

// แผงส่งช่างไปหน้างาน: เลือกช่างจากรายการที่เรียงตาม ETA แล้วกด "ส่ง[ชื่อ]ไปหน้างาน"
const DispatchPanel = ({ ticket, onDispatched }: DispatchPanelProps) => {
  const [suggestions, setSuggestions] = useState<EngineerSuggestions | null>(null)
  const [loadError, setLoadError] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    getJson<EngineerSuggestions>(
      `/api/tickets/${encodeURIComponent(ticket.code)}/engineer-suggestions`,
      controller.signal
    )
      .then(setSuggestions)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(errorMessage(error, 'โหลดรายชื่อช่างไม่สำเร็จ ลองรีเฟรชหน้าอีกครั้ง'))
        }
      })
    return () => controller.abort()
  }, [ticket.code])

  const selected = suggestions?.items.find((item) => item.engineer.id === selectedId) ?? null

  const send = async () => {
    if (!selected) return
    setSending(true)
    setSendError('')
    try {
      await postJson<Dispatch>(`/api/tickets/${encodeURIComponent(ticket.code)}/dispatches`, {
        engineerId: selected.engineer.id
      })
      onDispatched(selected.engineer.name)
    } catch (error) {
      setSendError(errorMessage(error, 'ส่งช่างไม่สำเร็จ ลองอีกครั้ง'))
      setSending(false)
    }
  }

  return (
    <Panel title="ส่งช่างไปหน้างาน" aside={selected ? TEAM_LABELS[selected.engineer.team] : undefined}>
      <div className="p-4">
        {loadError ? (
          <p role="alert" className="text-sm">
            {loadError}
          </p>
        ) : !suggestions ? (
          <p className="text-sm text-ink-2">กำลังหาช่างที่ไปถึงได้เร็วที่สุด...</p>
        ) : (
          <>
            <EngineerPicker
              items={suggestions.items}
              customerName={ticket.customer.name}
              selectedId={selectedId}
              onSelect={setSelectedId}
            />
            {sendError ? (
              <p role="alert" className="mt-3 text-sm">
                {sendError}
              </p>
            ) : null}
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedId(null)
                  setSendError('')
                }}
                className="inline-flex items-center gap-1.5 rounded-sm border border-line-strong bg-surface px-3.5 py-1.5 font-medium text-ink hover:bg-paper"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={send}
                disabled={!selected || sending}
                className="inline-flex items-center gap-1.5 rounded-sm border border-brand bg-brand px-3.5 py-1.5 font-medium text-surface hover:bg-brand-hover disabled:opacity-60"
              >
                <Truck aria-hidden="true" className="size-4" />
                {selected ? `ส่ง${firstNameOf(selected.engineer.name)}ไปหน้างาน` : 'ส่งช่างไปหน้างาน'}
              </button>
            </div>
          </>
        )}
      </div>
    </Panel>
  )
}

const AssignedEngineerPanel = ({
  engineer
}: {
  engineer: NonNullable<TicketDetail['engineer']>
}) => (
  <Panel title="ช่างผู้รับผิดชอบ" aside={TEAM_LABELS[engineer.team]}>
    <div className="p-4">
      <EngineerAvatar engineer={engineer} />
    </div>
  </Panel>
)

const InfoRow = ({
  icon: Icon,
  label,
  children
}: {
  icon: LucideIcon
  label: string
  children: ReactNode
}) => (
  <>
    <dt className="flex items-center gap-1.5 text-ink-2">
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      {label}
    </dt>
    <dd>{children}</dd>
  </>
)

const CustomerPanel = ({ ticket }: { ticket: TicketDetail }) => (
  <Panel title="ลูกค้าและสัญญา">
    <dl className="m-0 grid grid-cols-[112px_1fr] gap-x-3 gap-y-2 p-4 text-sm">
      <InfoRow icon={Building2} label="ลูกค้า">
        {ticket.customer.name}
      </InfoRow>
      <InfoRow icon={FileText} label="สัญญา">
        {ticket.contract.number}{' '}
        <TierBadge tier={ticket.contract.tier} label={TIER_LABELS[ticket.contract.tier]} />
      </InfoRow>
      <InfoRow icon={Calendar} label="เวลาบริการ">
        {SERVICE_HOURS[ticket.contract.tier]}
      </InfoRow>
      <InfoRow icon={MapPin} label="หน้างาน">
        {ticket.site?.name ?? 'ยังไม่ระบุหน้างาน'}
      </InfoRow>
      <InfoRow icon={Calendar} label="สิ้นสุดสัญญา">
        {formatThaiDate(ticket.contract.endDate)}
      </InfoRow>
    </dl>
  </Panel>
)

// หน้ารายละเอียด Ticket และการส่งช่าง (AC-7 ใน docs/specs/dispatch.md, Mockup 02-ticket-detail.png)
export const TicketDetailPage = () => {
  const { code = '' } = useParams()
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [reload, setReload] = useState(0)
  const [toast, setToast] = useState('')
  const clearToast = useCallback(() => setToast(''), [])

  useEffect(() => {
    const controller = new AbortController()
    getJson<TicketDetail>(`/api/tickets/${encodeURIComponent(code)}`, controller.signal)
      .then((ticket) => setState({ kind: 'ready', ticket, now: new Date() }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setState({
            kind: 'error',
            message: errorMessage(error, 'โหลด Ticket ไม่สำเร็จ ลองรีเฟรชหน้าอีกครั้ง')
          })
        }
      })
    return () => controller.abort()
  }, [code, reload])

  const onDispatched = (engineerName: string) => {
    setToast(`ส่ง${firstNameOf(engineerName)}ไปหน้างานแล้ว`)
    setReload((n) => n + 1)
  }

  const breadcrumb = (
    <div className="mb-2 text-sm text-ink-2">
      <Link className="text-brand hover:underline" to="/tickets">
        คิวงาน
      </Link>{' '}
      / {code}
    </div>
  )

  if (state.kind === 'loading') {
    return (
      <>
        {breadcrumb}
        <p className="text-ink-2">กำลังโหลด Ticket {code}...</p>
      </>
    )
  }
  if (state.kind === 'error') {
    return (
      <>
        {breadcrumb}
        <p role="alert">
          {state.message}{' '}
          <Link className="text-brand hover:underline" to="/tickets">
            กลับไปคิวงาน
          </Link>
        </p>
      </>
    )
  }

  const { ticket, now } = state
  const canDispatch = ticket.requiresOnsite && !ticket.engineer && ticket.status !== 'resolved'

  return (
    <>
      {breadcrumb}
      <div className="mb-4">
        <h1 className="text-xl font-semibold">{ticket.title}</h1>
        <div className="mt-0.5 flex items-center gap-2 text-sm text-ink-2">
          {ticket.customer.name}
          <TierBadge tier={ticket.contract.tier} label={TIER_LABELS[ticket.contract.tier]} />
          <PriorityBars level={ticket.priority} showWord />
          <span className="inline-flex items-center gap-1">
            <Phone aria-hidden="true" className="size-3.5 shrink-0" />
            แจ้งทาง{CHANNEL_LABELS[ticket.channel]}{' '}
            {bangkokDateKey(ticket.reportedAt) === bangkokDateKey(now) ? 'วันนี้ ' : ''}
            {formatDateTime(ticket.reportedAt, now)}
          </span>
        </div>
      </div>

      <SlaSteps
        steps={ticket.slaSteps.steps}
        currentIndex={ticket.slaSteps.currentIndex}
        sla={ticket.sla}
        pausedReason={ticket.pausedReason}
        now={now}
      />

      <div className="grid grid-cols-[minmax(0,1fr)_348px] items-start gap-6">
        <section className="grid gap-4" aria-label="ประวัติการสนทนา">
          {ticket.events.map((event) => (
            <EventItem key={event.id} event={event} now={now} />
          ))}
        </section>

        <aside className="grid gap-4" aria-label="รายละเอียด Ticket">
          <NextSlaPanel ticket={ticket} now={now} />
          {canDispatch ? <DispatchPanel ticket={ticket} onDispatched={onDispatched} /> : null}
          {ticket.engineer ? <AssignedEngineerPanel engineer={ticket.engineer} /> : null}
          <CustomerPanel ticket={ticket} />
        </aside>
      </div>

      <Toast message={toast} onDone={clearToast} />
    </>
  )
}
