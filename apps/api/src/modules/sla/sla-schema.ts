import { z } from 'zod'
import { CONTRACT_TIERS } from '../../db/schema'

export const slaQuery = z.object({
  tier: z.enum(CONTRACT_TIERS, 'ระดับสัญญาต้องเป็น premium, standard หรือ basic').optional()
})

export type SlaQuery = z.infer<typeof slaQuery>
