import { model, Schema, type Document, type Types } from 'mongoose'
import { DEAL_ACTIVITY_TYPES, type DealActivityType } from '../types/dealActivity.ts'
import { DEAL_STAGES, type DealStage } from '../types/dealLifecycle.ts'

export interface DealActivityDocument extends Document {
  deal: Types.ObjectId
  actor: Types.ObjectId
  type: DealActivityType
  fromStage: DealStage | null
  toStage: DealStage | null
  reason: string | null
  note: string | null
  previousOwner: Types.ObjectId | null
  newOwner: Types.ObjectId | null
  createdAt: Date
}

const dealActivitySchema = new Schema<DealActivityDocument>(
  {
    deal: {
      type: Schema.Types.ObjectId,
      ref: 'Deal',
      required: true,
    },
    actor: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    type: {
      type: String,
      enum: DEAL_ACTIVITY_TYPES,
      required: true,
    },
    fromStage: {
      type: String,
      enum: DEAL_STAGES,
      default: null,
    },
    toStage: {
      type: String,
      enum: DEAL_STAGES,
      default: null,
    },
    reason: { type: String, default: null },
    note: { type: String, default: null },
    previousOwner: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    newOwner: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
)

dealActivitySchema.index({ deal: 1, createdAt: 1 })
dealActivitySchema.index({ deal: 1, type: 1, createdAt: 1 })

const appendOnlyError = () => new Error('DealActivity records are append-only.')

dealActivitySchema.pre('save', function () {
  if (!this.isNew) {
    throw appendOnlyError()
  }
})


dealActivitySchema.pre('updateOne', function () {
  throw appendOnlyError()
})

dealActivitySchema.pre('updateMany', function () {
  throw appendOnlyError()
})

dealActivitySchema.pre('findOneAndUpdate', function () {
  throw appendOnlyError()
})

dealActivitySchema.pre('replaceOne', function () {
  throw appendOnlyError()
})

dealActivitySchema.pre('findOneAndReplace', function () {
  throw appendOnlyError()
})

dealActivitySchema.pre('deleteOne', function () {
  throw appendOnlyError()
})

dealActivitySchema.pre('deleteMany', function () {
  throw appendOnlyError()
})

dealActivitySchema.pre('findOneAndDelete', function () {
  throw appendOnlyError()
})


dealActivitySchema.pre('updateOne', { document: true, query: false }, function () {
  throw appendOnlyError()
})

dealActivitySchema.pre('deleteOne', { document: true, query: false }, function () {
  throw appendOnlyError()
})

dealActivitySchema.pre('bulkWrite', function () {
  throw appendOnlyError()
})

export const DealActivity = model<DealActivityDocument>('DealActivity', dealActivitySchema)
