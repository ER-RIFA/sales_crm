import mongoose from 'mongoose'
import { app } from './app.ts'
import { env } from './config/env.ts'
import { connectToDatabase } from './database.ts'
import { createGracefulShutdown } from './shutdown.ts'

async function startServer(): Promise<void> {
  try {
    await connectToDatabase()
    const server = app.listen(env.PORT, () => {
      console.log(`Backend listening on http://localhost:${env.PORT}`)
    })
    const shutdown = createGracefulShutdown(server, () => mongoose.disconnect(), (failure, error) => {
      console.error(JSON.stringify({
        event: 'server_shutdown_error',
        failure,
        errorType: error instanceof Error ? error.name : undefined,
      }))
      process.exitCode = 1
    })

    process.on('SIGTERM', () => {
      void shutdown()
    })
    process.on('SIGINT', () => {
      void shutdown()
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
