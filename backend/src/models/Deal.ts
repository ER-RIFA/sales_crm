import { model, Schema, type Document, type Types } from 'mongoose'
import { DEAL_STAGES, type DealStage } from '../types/dealLifecycle.ts'

export interface DealDocument extends Document {
  title: string
  value: Types.Decimal128
  expectedCloseDate: Date
  ownerSalesRep: Types.ObjectId
  company: Types.ObjectId
  stage: DealStage
  stageBeforeClosure: DealStage | null
  pastDueDismissedBy: Types.ObjectId | null
  pastDueDismissedForExpectedCloseDate: Date | null
  pastDueContextVersion: number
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
    stage: {
      type: String,
      enum: DEAL_STAGES,
      required: true,
      default: 'NEW',
    },
    stageBeforeClosure: {
      type: String,
      enum: DEAL_STAGES,
      default: null,
      validate: {
        validator: (value: unknown) =>
          value === null || (typeof value === 'string' && DEAL_STAGES.includes(value as DealStage)),
        message: 'stageBeforeClosure must be a valid Deal stage or null.',
      },
    },
    pastDueDismissedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    pastDueDismissedForExpectedCloseDate: { type: Date, default: null },
    pastDueContextVersion: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: (value: number) => Number.isSafeInteger(value),
        message: 'pastDueContextVersion must be a non-negative safe integer.',
      },
    },
  },
  { timestamps: true },
)

dealSchema.index({ ownerSalesRep: 1 })
dealSchema.index({ company: 1 })
dealSchema.index({ ownerSalesRep: 1, updatedAt: -1 })
dealSchema.index({ stage: 1, expectedCloseDate: 1 })
dealSchema.index({ stage: 1 })

export const Deal = model<DealDocument>('Deal', dealSchema)
