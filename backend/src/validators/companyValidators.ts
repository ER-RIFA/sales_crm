import { z } from 'zod'

const companyFields = {
  name: z.string().trim().min(1),
  industry: z.string().trim().min(1),
  website: z.string().trim().url(),
}

const ownerSalesRepIdSchema = z.string().regex(/^[\da-f]{24}$/i)

export const createCompanySchema = z
  .object({
    ...companyFields,
    ownerSalesRepId: ownerSalesRepIdSchema.optional(),
  })
  .strict()

export const updateCompanySchema = z
  .object({
    ...companyFields,
    ownerSalesRepId: ownerSalesRepIdSchema,
  })
  .partial()
  .strict()
  .refine((company) => Object.keys(company).length > 0, 'At least one field is required.')

export type CreateCompanyInput = z.infer<typeof createCompanySchema>
export type UpdateCompanyInput = z.infer<typeof updateCompanySchema>
