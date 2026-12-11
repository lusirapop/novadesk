import { z } from 'zod'
import { DISPATCH_STATUSES } from '../../db/schema'

export const dispatchIdParam = z.object({
  id: z
    .string()
    .regex(/^\d+$/, 'รหัสการส่งช่างต้องเป็นตัวเลข')
    .transform((value) => Number(value))
})

export const createDispatchInput = z.object({
  engineerId: z.string('ต้องเลือกช่าง').min(1, 'ต้องเลือกช่าง')
})

export const updateDispatchInput = z.object({
  status: z.enum(DISPATCH_STATUSES, 'สถานะต้องเป็น assigned, en_route, onsite หรือ done')
})

export type CreateDispatchInput = z.infer<typeof createDispatchInput>
export type UpdateDispatchInput = z.infer<typeof updateDispatchInput>
