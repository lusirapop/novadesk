import { X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ApiError,
  getJson,
  postJson,
  TICKET_CHANNELS,
  type Contract,
  type CreatedTicket,
  type Customer,
  type TicketChannel
} from '../lib/api'
import { formatThaiDate, TIER_LABELS } from '../lib/format'

const CHANNEL_LABELS: Record<TicketChannel, string> = {
  phone: 'โทรศัพท์',
  email: 'อีเมล',
  line: 'LINE',
  portal: 'Portal ลูกค้า'
}

const PRIORITIES = [
  { value: 1, label: 'P1 วิกฤต' },
  { value: 2, label: 'P2 สูง' },
  { value: 3, label: 'P3 ปานกลาง' },
  { value: 4, label: 'P4 คำขอบริการ' }
] as const

type Props = {
  customers: Customer[]
  onClose: () => void
  onCreated: (ticket: CreatedTicket) => void
}

type FieldErrors = Partial<Record<'customerId' | 'contractId' | 'title', string>>

const fieldClass =
  'w-full rounded-sm border border-line-strong bg-surface px-2.5 py-1.5 disabled:bg-paper disabled:text-ink-2'

// ฟอร์มรับแจ้งเหตุ: ต้องเลือกลูกค้าก่อน แล้วจึงเลือกสัญญาของลูกค้ารายนั้นได้ (AC-5)
// ใช้ <dialog> ของ HTML: Esc ปิดได้ และคืนโฟกัสให้ปุ่มที่เปิดเมื่อปิด
export const TicketIntakeDialog = ({ customers, onClose, onCreated }: Props) => {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const customerRef = useRef<HTMLSelectElement>(null)
  const [customerId, setCustomerId] = useState('')
  const [contracts, setContracts] = useState<Contract[]>([])
  const [contractId, setContractId] = useState('')
  const [title, setTitle] = useState('')
  const [priority, setPriority] = useState<1 | 2 | 3 | 4>(3)
  const [channel, setChannel] = useState<TicketChannel>('phone')
  const [requiresOnsite, setRequiresOnsite] = useState(false)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [apiError, setApiError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    dialogRef.current?.showModal()
    // showModal โฟกัสปุ่มปิดก่อน จึงย้ายโฟกัสไปช่องแรกของฟอร์มเอง
    customerRef.current?.focus()
  }, [])

  const selectCustomer = (id: string) => {
    setCustomerId(id)
    setContractId('')
    setContracts([])
  }

  useEffect(() => {
    if (!customerId) return
    const controller = new AbortController()
    getJson<{ items: Contract[] }>(`/api/contracts?customerId=${customerId}`, controller.signal)
      .then((data) => setContracts(data.items))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setApiError(error instanceof Error ? error.message : 'โหลดสัญญาไม่สำเร็จ')
        }
      })
    return () => controller.abort()
  }, [customerId])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const next: FieldErrors = {}
    if (!customerId) next.customerId = 'เลือกลูกค้าก่อนบันทึก'
    if (!contractId) next.contractId = 'เลือกสัญญา MA ของลูกค้าก่อนบันทึก เพื่อให้ระบบคำนวณ SLA ได้'
    if (!title.trim()) next.title = 'ระบุเรื่องที่ลูกค้าแจ้ง'
    setErrors(next)
    setApiError('')
    if (Object.keys(next).length > 0) return

    setSaving(true)
    try {
      const ticket = await postJson<CreatedTicket>('/api/tickets', {
        customerId,
        contractId,
        title: title.trim(),
        priority,
        channel,
        requiresOnsite
      })
      onCreated(ticket)
    } catch (error) {
      setApiError(
        error instanceof ApiError || error instanceof Error
          ? error.message
          : 'บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง'
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="intake-title"
      onClose={onClose}
      className="m-auto w-full max-w-lg rounded-md border border-line bg-surface p-0 text-ink backdrop:bg-ink/40"
    >
      <form noValidate onSubmit={submit} className="grid gap-4 p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="intake-title" className="text-xl font-semibold">
              รับแจ้งเหตุ
            </h2>
            <p className="text-sm text-ink-2">เลือกลูกค้าและสัญญาก่อน เพื่อให้ระบบคำนวณ SLA ได้</p>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="ปิดหน้าต่างรับแจ้งเหตุ"
            className="rounded-sm p-1 text-ink-2 hover:bg-paper"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>

        {apiError && (
          <p role="alert" className="rounded-sm border border-line-strong bg-paper px-3 py-2">
            {apiError}
          </p>
        )}

        <label className="grid gap-1">
          <span className="text-sm text-ink-2">ลูกค้า</span>
          <select
            ref={customerRef}
            value={customerId}
            onChange={(event) => selectCustomer(event.target.value)}
            aria-invalid={Boolean(errors.customerId)}
            aria-describedby={errors.customerId ? 'err-customer' : undefined}
            className={fieldClass}
          >
            <option value="">เลือกลูกค้า</option>
            {customers.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.name}
              </option>
            ))}
          </select>
          {errors.customerId && (
            <span id="err-customer" className="text-sm text-ink">
              {errors.customerId}
            </span>
          )}
        </label>

        <label className="grid gap-1">
          <span className="text-sm text-ink-2">สัญญา MA</span>
          <select
            value={contractId}
            onChange={(event) => setContractId(event.target.value)}
            disabled={!customerId}
            aria-invalid={Boolean(errors.contractId)}
            aria-describedby={errors.contractId ? 'err-contract' : undefined}
            className={fieldClass}
          >
            <option value="">{customerId ? 'เลือกสัญญา' : 'เลือกลูกค้าก่อน'}</option>
            {contracts.map((contract) => (
              <option key={contract.id} value={contract.id}>
                {contract.number} · {TIER_LABELS[contract.tier]} · สิ้นสุด{' '}
                {formatThaiDate(contract.endDate)}
              </option>
            ))}
          </select>
          {errors.contractId && (
            <span id="err-contract" className="text-sm text-ink">
              {errors.contractId}
            </span>
          )}
        </label>

        <label className="grid gap-1">
          <span className="text-sm text-ink-2">เรื่อง</span>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={200}
            placeholder="เช่น Wi-Fi ชั้น 3 ใช้งานไม่ได้"
            aria-invalid={Boolean(errors.title)}
            aria-describedby={errors.title ? 'err-title' : undefined}
            className={`${fieldClass} placeholder:text-ink-3`}
          />
          {errors.title && (
            <span id="err-title" className="text-sm text-ink">
              {errors.title}
            </span>
          )}
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="grid gap-1">
            <span className="text-sm text-ink-2">ระดับความสำคัญ</span>
            <select
              value={priority}
              onChange={(event) => setPriority(Number(event.target.value) as 1 | 2 | 3 | 4)}
              className={fieldClass}
            >
              {PRIORITIES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            <span className="text-sm text-ink-2">ช่องทางแจ้ง</span>
            <select
              value={channel}
              onChange={(event) => setChannel(event.target.value as TicketChannel)}
              className={fieldClass}
            >
              {TICKET_CHANNELS.map((value) => (
                <option key={value} value={value}>
                  {CHANNEL_LABELS[value]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={requiresOnsite}
            onChange={(event) => setRequiresOnsite(event.target.checked)}
            className="size-4 accent-brand"
          />
          ต้องไปหน้างาน
        </label>

        <div className="flex justify-end gap-2 border-t border-line pt-4">
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="rounded-sm border border-line-strong bg-surface px-3.5 py-1.5 hover:bg-paper"
          >
            ยกเลิก
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-sm border border-brand bg-brand px-3.5 py-1.5 font-medium text-surface hover:bg-brand-hover disabled:opacity-60"
          >
            {saving ? 'กำลังบันทึก...' : 'บันทึก Ticket'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
