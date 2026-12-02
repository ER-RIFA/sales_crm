import { z } from 'zod'
import { COLLABORATOR_PERMISSIONS } from '../types/collaboration.ts'
import { objectIdSchema } from './sharedValidators.ts'

export const addCollaboratorSchema = z
  .object({
    salesRepId: objectIdSchema,
    permission: z.enum(COLLABORATOR_PERMISSIONS),
  })
  .strict()

export type AddCollaboratorInput = z.infer<typeof addCollaboratorSchema>
