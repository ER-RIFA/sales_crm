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
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : 'Backend startup failed during database initialization.',
    )
    await mongoose.disconnect()
    process.exitCode = 1
  }
}

void startServer()
