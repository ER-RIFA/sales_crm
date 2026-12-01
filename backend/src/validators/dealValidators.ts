import { Types } from 'mongoose'
import { z } from 'zod'
import { DEAL_ACTIVITY_TYPES } from '../types/dealActivity.ts'
import { DEAL_STAGES } from '../types/dealLifecycle.ts'

const objectIdSchema = z.string().regex(/^[\da-f]{24}$/i)

const dealIdsSchema = z
  .array(objectIdSchema)
  .min(1)
  .max(100, 'must contain at most 100 Deal IDs')
  .superRefine((dealIds, context) => {
    if (new Set(dealIds.map((dealId) => dealId.toLowerCase())).size !== dealIds.length) {
      context.addIssue({
        code: 'custom',
        message: 'Deal IDs must be unique.',
      })
    }
  })

const decimalValueSchema = z
  .string()
  .trim()
  .regex(/^-?\d+(?:\.\d+)?$/)
  .refine((value) => {
    try {
      Types.Decimal128.fromString(value)
      return true
    } catch {
      return false
    }
  }, 'must fit the Decimal128 precision and range')

const dealFields = {
  title: z.string().trim().min(1),
  value: decimalValueSchema,
  expectedCloseDate: z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
  companyId: objectIdSchema,
}

export const createDealSchema = z
  .object({
    ...dealFields,
    ownerSalesRepId: objectIdSchema.optional(),
  })
  .strict()

export const updateDealSchema = z
  .object({
    ...dealFields,
    ownerSalesRepId: objectIdSchema,
  })
  .partial()
  .strict()
  .refine((deal) => Object.keys(deal).length > 0, 'At least one field is required.')

export const transitionDealStageSchema = z
  .object({
    stage: z.enum(DEAL_STAGES),
    reason: z.string().optional(),
  })
  .strict()

export const bulkReassignDealsSchema = z
  .object({
    dealIds: dealIdsSchema,
    ownerSalesRepId: objectIdSchema,
  })
  .strict()

export const bulkAdvanceDealsSchema = z
  .object({
    dealIds: dealIdsSchema,
    stage: z.enum(DEAL_STAGES),
  })
  .strict()

export const reopenDealSchema = z.object({}).strict()

export const addDealNoteSchema = z
  .object({
    note: z.string().trim().min(1),
  })
  .strict()

const positiveIntegerQuerySchema = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .refine(Number.isSafeInteger)

export const listDealsQuerySchema = z
  .object({
    search: z.string().trim().min(1).optional(),
    companyId: objectIdSchema.optional(),
    stage: z.enum(DEAL_STAGES).optional(),
    ownerSalesRepId: objectIdSchema.optional(),
    sortBy: z.enum(['value', 'expectedCloseDate', 'updatedAt']).optional().transform(
      (value) => value ?? 'updatedAt',
    ),
    sortOrder: z.enum(['asc', 'desc']).optional().transform((value) => value ?? 'desc'),
    page: positiveIntegerQuerySchema.optional().transform((value) => value ?? 1),
    pageSize: positiveIntegerQuerySchema
      .refine((value) => value <= 100, 'must be at most 100')
      .optional()
      .transform((value) => value ?? 25),
  })
  .strict()
  .superRefine(({ page, pageSize }, context) => {
    if (!Number.isSafeInteger((page - 1) * pageSize)) {
      context.addIssue({
        code: 'custom',
        path: ['page'],
        message: 'must be small enough to calculate a safe page offset',
      })
    }
  })

export const listDealActivityQuerySchema = z
  .object({
    type: z.enum(DEAL_ACTIVITY_TYPES).optional(),
    dealId: objectIdSchema.optional(),
    search: z.string().trim().min(1).max(100).optional(),
    page: positiveIntegerQuerySchema.optional().transform((value) => value ?? 1),
    pageSize: positiveIntegerQuerySchema
      .refine((value) => value <= 100, 'must be at most 100')
      .optional()
      .transform((value) => value ?? 25),
  })
  .strict()
  .superRefine(({ page, pageSize }, context) => {
    if (!Number.isSafeInteger((page - 1) * pageSize)) {
      context.addIssue({
        code: 'custom',
        path: ['page'],
        message: 'must be small enough to calculate a safe page offset',
      })
    }
  })

export type CreateDealInput = z.infer<typeof createDealSchema>
export type UpdateDealInput = z.infer<typeof updateDealSchema>
export type TransitionDealStageInput = z.infer<typeof transitionDealStageSchema>
export type BulkReassignDealsInput = z.infer<typeof bulkReassignDealsSchema>
export type BulkAdvanceDealsInput = z.infer<typeof bulkAdvanceDealsSchema>
export type AddDealNoteInput = z.infer<typeof addDealNoteSchema>
export type ListDealsQuery = z.infer<typeof listDealsQuerySchema>
export type ListDealActivityQuery = z.infer<typeof listDealActivityQuerySchema>
