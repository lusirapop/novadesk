import { Check } from 'lucide-react'
import type { SlaState, SlaStep, TicketDetail } from '../lib/api'
import { formatDateTime, formatDuration } from '../lib/format'

// สีของขั้นปัจจุบันตามสถานะ SLA (สี SLA ใช้กับ SLA เท่านั้น)
const CURRENT_TEXT: Record<SlaState, string> = {
  ok: 'text-sla-ok',
  risk: 'text-sla-risk',
  breach: 'text-sla-breach',
  paused: 'text-ink-2'
}
const CURRENT_LINE: Record<SlaState, string> = {
  ok: 'shadow-[inset_0_3px_0_var(--color-sla-ok)]',
  risk: 'shadow-[inset_0_3px_0_var(--color-sla-risk)]',
  breach: 'shadow-[inset_0_3px_0_var(--color-sla-breach)]',
  paused: 'shadow-[inset_0_3px_0_var(--color-sla-paused)]'
}

type Props = {
  steps: SlaStep[]
  currentIndex: number
  sla: TicketDetail['sla']
  pausedReason: string | null
  now: Date
}

const doneText = (step: SlaStep, now: Date) => {
  if (!step.doneAt) return ''
  const time = formatDateTime(step.doneAt, now)
  if (step.targetMinutes === null) return time
  if (step.metTarget)
    return `${time} ภายใน ${formatDuration(step.targetMinutes, step.businessTime)}`
  const late = (Date.parse(step.doneAt) - Date.parse(step.dueAt ?? step.doneAt)) / 60_000
  return `${time} เกิน ${formatDuration(late)}`
}

const remainingText = (sla: TicketDetail['sla'], pausedReason: string | null) => {
  if (sla.state === 'paused') return `หยุดนับ ${pausedReason ?? 'รอลูกค้า'}`
  return sla.remainingMinutes > 0
    ? `เหลือ ${formatDuration(sla.remainingMinutes, sla.businessTime)}`
    : `เกิน ${formatDuration(sla.remainingMinutes, sla.businessTime)}`
}

// ขั้น SLA ใต้หัวข้อ: ขั้นที่ผ่านแล้วมีไอคอน check ขั้นปัจจุบันมีเส้นบนสีตาม SLA (design.md หัวข้อ 4)
export const SlaSteps = ({ steps, currentIndex, sla, pausedReason, now }: Props) => (
  <ol
    aria-label="ขั้น SLA"
    className={`mb-6 grid rounded-md border border-line bg-surface ${steps.length === 4 ? 'grid-cols-4' : 'grid-cols-3'}`}
  >
    {steps.map((step, index) => {
      const isCurrent = index === currentIndex
      const isLast = index === steps.length - 1
      return (
        <li
          key={step.key}
          aria-current={isCurrent ? 'step' : undefined}
          className={`px-4 py-3 ${isLast ? '' : 'border-r border-line'} ${isCurrent ? CURRENT_LINE[sla.state] : ''}`}
        >
          <b className="flex items-center gap-1 font-semibold">
            {step.name}
            {step.doneAt ? (
              <>
                <Check
                  aria-hidden="true"
                  className={`size-4 shrink-0 ${step.metTarget ? 'text-sla-ok' : 'text-sla-breach'}`}
                />
                <span className="sr-only">ผ่านแล้ว</span>
              </>
            ) : null}
          </b>
          {step.doneAt ? (
            <span className={`block text-sm ${step.metTarget ? 'text-ink-2' : 'text-sla-breach'}`}>
              {doneText(step, now)}
            </span>
          ) : isCurrent && (step.dueAt || sla.state === 'paused') ? (
            <span className={`block text-sm font-semibold ${CURRENT_TEXT[sla.state]}`}>
              {sla.state === 'paused' || !step.dueAt
                ? remainingText(sla, pausedReason)
                : `ภายใน ${formatDateTime(step.dueAt, now)} ${remainingText(sla, pausedReason)}`}
            </span>
          ) : step.dueAt ? (
            <span className="block text-sm text-ink-2">
              ภายใน {formatDateTime(step.dueAt, now)}
            </span>
          ) : null}
        </li>
      )
    })}
  </ol>
)
