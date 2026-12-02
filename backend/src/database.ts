import mongoose from 'mongoose'
import { env } from './config/env.ts'
import { Company } from './models/Company.ts'
import { CompanyCollaborator } from './models/CompanyCollaborator.ts'
import { DealCollaborator } from './models/DealCollaborator.ts'
import { DealActivity } from './models/DealActivity.ts'
import { Deal } from './models/Deal.ts'
import { User } from './models/User.ts'

export async function connectToDatabase(): Promise<void> {
  mongoose.connection.on('error', () => {
    console.error('MongoDB reported a connection error.')
  })

  try {
    await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 10_000 })
  } catch {
    throw new Error('Unable to connect to MongoDB.')
  }

  try {
    await Promise.all([
      User.init(),
      Company.init(),
      Deal.init(),
      DealActivity.init(),
      CompanyCollaborator.init(),
      DealCollaborator.init(),
    ])
  } catch {
    throw new Error(
      'Unable to initialize required MongoDB indexes for User, Company, Deal, DealActivity, CompanyCollaborator, and DealCollaborator.',
    )
  }
}
