// ชนิดข้อมูลและตัวช่วยเรียก NovaDesk API (Vite ส่งต่อ /api ไปที่พอร์ต 3000)

export type ContractTier = 'premium' | 'standard' | 'basic'
export type TicketStatus =
  'new' | 'acknowledged' | 'in_progress' | 'en_route' | 'waiting_customer' | 'resolved'
export type SlaState = 'ok' | 'risk' | 'breach' | 'paused'

export type TicketListItem = {
  id: number
  code: string
  title: string
  priority: 1 | 2 | 3 | 4
  status: TicketStatus
  statusLabel: string
  requiresOnsite: boolean
  customer: { id: string; name: string }
  contract: { id: string; number: string; tier: ContractTier; tierLabel: string }
  engineer: { id: string; name: string; initials: string } | null
  sla: {
    state: SlaState
    label: string
    target: string
    usedPercent: number
    remainingMinutes: number
  }
}

export type Customer = { id: string; name: string }

export type Contract = {
  id: string
  number: string
  customerId: string
  tier: ContractTier
  startDate: string
  endDate: string
}

export const TICKET_CHANNELS = ['phone', 'email', 'line', 'portal'] as const
export type TicketChannel = (typeof TICKET_CHANNELS)[number]

export type CreateTicketBody = {
  customerId: string
  contractId: string
  title: string
  priority: 1 | 2 | 3 | 4
  channel: TicketChannel
  requiresOnsite: boolean
}

export type CreatedTicket = { code: string }

type ApiErrorBody = { error: { code: string; message: string } }

/** Error จาก API พร้อม code และข้อความภาษาไทยที่ API ตอบมา */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

const toApiError = async (res: Response, path: string) => {
  const body = (await res.json().catch(() => null)) as ApiErrorBody | null
  return new ApiError(
    body?.error.code ?? `HTTP_${res.status}`,
    body?.error.message ?? `เรียก ${path} ไม่สำเร็จ (${res.status})`
  )
}

export const getJson = async <T>(path: string, signal?: AbortSignal): Promise<T> => {
  const res = await fetch(path, { signal })
  if (!res.ok) throw await toApiError(res, path)
  return (await res.json()) as T
}

export const patchJson = async <T>(path: string, body: unknown): Promise<T> => {
  const res = await fetch(path, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  if (!res.ok) throw await toApiError(res, path)
  return (await res.json()) as T
}

export const postJson = async <T>(path: string, body: unknown): Promise<T> => {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  if (!res.ok) throw await toApiError(res, path)
  return (await res.json()) as T
}

// ---------- รายละเอียด Ticket และการส่งช่าง (Day 2) ----------

export type EngineerTeam = 'network' | 'server' | 'onsite'
export type EngineerStatus = 'available' | 'busy' | 'en_route' | 'onsite' | 'off'

export type EngineerSummary = {
  id: string
  name: string
  initials: string
  team: EngineerTeam
  status: EngineerStatus
}

export type TicketEvent = {
  id: number
  kind: 'customer_message' | 'reply' | 'internal_note' | 'system'
  author: string
  body: string
  createdAt: string
}

export type SlaStep = {
  key: 'reported' | 'ack' | 'onsite' | 'resolve'
  name: string
  targetMinutes: number | null
  /** นับเฉพาะเวลาทำการหรือไม่ (Standard, Basic และขั้นแก้ไขเสร็จของ P4) */
  businessTime: boolean
  dueAt: string | null
  doneAt: string | null
  metTarget: boolean | null
  /** เสร็จช้ากว่ากำหนดกี่นาที (นาทีทำการเมื่อ businessTime) */
  lateMinutes: number | null
}

export type TicketDetail = {
  id: number
  code: string
  title: string
  priority: 1 | 2 | 3 | 4
  status: TicketStatus
  channel: TicketChannel
  requiresOnsite: boolean
  pausedReason: string | null
  reportedAt: string
  customer: { id: string; name: string; contactName: string }
  contract: Contract
  site: { id: string; name: string; address: string } | null
  engineer: EngineerSummary | null
  sla: {
    state: SlaState
    remainingMinutes: number
    label: string
    /** ระยะ SLA เช่น "SLA 2 ชม." หรือเหตุผลที่หยุดนับเมื่อ state เป็น paused */
    target: string
    usedPercent: number
    /** remainingMinutes เป็นนาทีทำการหรือไม่ */
    businessTime: boolean
  }
  slaSteps: { steps: SlaStep[]; currentIndex: number }
  events: TicketEvent[]
}

export type EngineerSuggestion = {
  engineer: EngineerSummary
  distanceKm: number
  etaMinutes: number
  sameCustomer: boolean
  fitsSla: boolean
  lateByMinutes: number
}

export type EngineerSuggestions = {
  ticket: { code: string; siteId: string; onsiteRemainingMinutes: number }
  items: EngineerSuggestion[]
}

export type DispatchStatus = 'assigned' | 'en_route' | 'onsite' | 'done'
export type Dispatch = { id: number; engineerId: string; status: DispatchStatus }

// ---------- SLA วันนี้และการแจ้งเตือน (Day 3) ----------

export type SlaSummary = {
  compliance30d: { percent: number; met: number; total: number; target: number }
  breachNow: { count: number; longestMinutes: number }
  breachWithinHour: { count: number; unassigned: number }
  paused: { count: number; longestMinutes: number }
  breachByCustomer30d: { customerId: string; name: string; count: number }[]
}

export type NotificationRuleKind = 'risk' | 'eta_late' | 'breach' | 'premium_p1_unassigned'

export type NotificationRule = {
  id: string
  kind: NotificationRuleKind
  name: string
  description: string
  enabled: boolean
}

export type AppNotification = {
  id: number
  ruleId: string
  ticketCode: string
  stage: string
  state: string
  message: string
  createdAt: string
  readAt: string | null
}
