import { model, Schema, type Document, type Types } from 'mongoose'
import { COLLABORATOR_PERMISSIONS, type CollaboratorPermission } from '../types/collaboration.ts'

export interface CompanyCollaboratorDocument extends Document {
  company: Types.ObjectId
  salesRep: Types.ObjectId
  permission: CollaboratorPermission
  createdAt: Date
  updatedAt: Date
}

const companyCollaboratorSchema = new Schema<CompanyCollaboratorDocument>(
  {
    company: {
      type: Schema.Types.ObjectId,
      ref: 'Company',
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

companyCollaboratorSchema.index({ company: 1, salesRep: 1 }, { unique: true })
companyCollaboratorSchema.index({ salesRep: 1, company: 1 })

export const CompanyCollaborator = model<CompanyCollaboratorDocument>(
  'CompanyCollaborator',
  companyCollaboratorSchema,
)
