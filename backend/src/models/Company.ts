import { model, Schema, type Document, type Types } from 'mongoose'

export interface CompanyDocument extends Document {
  name: string
  industry: string
  website: string
  ownerSalesRep: Types.ObjectId
  archivedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

const companySchema = new Schema<CompanyDocument>(
  {
    name: { type: String, required: true, trim: true },
    industry: { type: String, required: true, trim: true },
    website: { type: String, required: true, trim: true },
    ownerSalesRep: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true },
)

companySchema.index({ ownerSalesRep: 1, archivedAt: 1 })

export const Company = model<CompanyDocument>('Company', companySchema)
