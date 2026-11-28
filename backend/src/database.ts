import mongoose from 'mongoose'
import { env } from './config/env.ts'
import { User } from './models/User.ts'

export async function connectToDatabase(): Promise<void> {
  mongoose.connection.on('error', () => {
    console.error('MongoDB reported a connection error.')
  })

  try {
    await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 10_000 })
    await User.init()
  } catch {
    throw new Error('Unable to connect to MongoDB or initialize the User index.')
  }
}
