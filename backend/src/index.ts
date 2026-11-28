import mongoose from 'mongoose'
import { app } from './app.ts'
import { env } from './config/env.ts'
import { connectToDatabase } from './database.ts'

async function startServer(): Promise<void> {
  try {
    await connectToDatabase()
    app.listen(env.PORT, () => {
      console.log(`Backend listening on http://localhost:${env.PORT}`)
    })
  } catch {
    console.error('MongoDB connection failed. Check MONGODB_URI and Atlas network access.')
    await mongoose.disconnect()
    process.exitCode = 1
  }
}

void startServer()
