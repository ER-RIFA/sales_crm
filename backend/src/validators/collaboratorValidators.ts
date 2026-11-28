import { z } from 'zod'
import { COLLABORATOR_PERMISSIONS } from '../types/collaboration.ts'

export const objectIdSchema = z.string().regex(/^[\da-f]{24}$/i)

export const addCollaboratorSchema = z
  .object({
    salesRepId: objectIdSchema,
    permission: z.enum(COLLABORATOR_PERMISSIONS),
  })
  .strict()

export type AddCollaboratorInput = z.infer<typeof addCollaboratorSchema>
