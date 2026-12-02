import { z } from 'zod'
import { objectIdSchema } from './sharedValidators.ts'

const companyFields = {
  name: z.string().trim().min(1).max(200, 'must be at most 200 characters'),
  industry: z.string().trim().min(1).max(100, 'must be at most 100 characters'),
  website: z.string().trim().max(2048, 'must be at most 2048 characters').url(),
}

export const createCompanySchema = z
  .object({
    ...companyFields,
    ownerSalesRepId: objectIdSchema.optional(),
  })
  .strict()

export const updateCompanySchema = z
  .object({
    ...companyFields,
    ownerSalesRepId: objectIdSchema,
  })
  .partial()
  .strict()
  .refine((company) => Object.keys(company).length > 0, 'At least one field is required.')

export type CreateCompanyInput = z.infer<typeof createCompanySchema>
export type UpdateCompanyInput = z.infer<typeof updateCompanySchema>
