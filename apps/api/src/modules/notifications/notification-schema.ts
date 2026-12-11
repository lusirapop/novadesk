import { z } from 'zod'

export const ruleIdParam = z.object({
  id: z.string().trim().min(1, 'ต้องระบุรหัสกฎ')
})

export const updateRuleInput = z.strictObject({
  enabled: z.boolean('enabled ต้องเป็น true หรือ false')
})

export type UpdateRuleInput = z.infer<typeof updateRuleInput>
