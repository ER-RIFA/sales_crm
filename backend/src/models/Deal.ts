import { model, Schema, type Document, type Types } from 'mongoose'

export interface DealDocument extends Document {
  title: string
  value: Types.Decimal128
  expectedCloseDate: Date
  ownerSalesRep: Types.ObjectId
  company: Types.ObjectId
  createdAt: Date
  updatedAt: Date
}

const dealSchema = new Schema<DealDocument>(
  {
    title: { type: String, required: true, trim: true },
    value: { type: Schema.Types.Decimal128, required: true },
    expectedCloseDate: { type: Date, required: true },
    ownerSalesRep: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    company: {
      type: Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
    },
  },
  { timestamps: true },
)

dealSchema.index({ ownerSalesRep: 1 })
dealSchema.index({ company: 1 })

export const Deal = model<DealDocument>('Deal', dealSchema)
