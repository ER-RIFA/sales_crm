import { model, Schema, type Document, type Types } from 'mongoose'
import { COLLABORATOR_PERMISSIONS, type CollaboratorPermission } from '../types/collaboration.ts'

export interface DealCollaboratorDocument extends Document {
  deal: Types.ObjectId
  salesRep: Types.ObjectId
  permission: CollaboratorPermission
  createdAt: Date
  updatedAt: Date
}

const dealCollaboratorSchema = new Schema<DealCollaboratorDocument>(
  {
    deal: {
      type: Schema.Types.ObjectId,
      ref: 'Deal',
      required: true,
    },
    salesRep: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    permission: {
      type: String,
      enum: COLLABORATOR_PERMISSIONS,
      required: true,
    },
  },
  { timestamps: true },
)

dealCollaboratorSchema.index({ deal: 1, salesRep: 1 }, { unique: true })
dealCollaboratorSchema.index({ salesRep: 1, deal: 1 })

export const DealCollaborator = model<DealCollaboratorDocument>(
  'DealCollaborator',
  dealCollaboratorSchema,
)
