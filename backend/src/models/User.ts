import { model, Schema, type Document } from 'mongoose'

export const USER_ROLES = ['MANAGER', 'SALES_REP'] as const
export type UserRole = (typeof USER_ROLES)[number]

export interface UserDocument extends Document {
  name: string
  email: string
  passwordHash: string
  role: UserRole
  createdAt: Date
  updatedAt: Date
}

const userSchema = new Schema<UserDocument>(
  {
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 100 },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
    },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: USER_ROLES, required: true, default: 'SALES_REP' },
  },
  { timestamps: true },
)

userSchema.index({ email: 1 }, { unique: true })

export const User = model<UserDocument>('User', userSchema)
