type ShutdownFailure = 'server-close' | 'timeout' | 'database-close'

interface ShutdownServer {
  close(callback: (error?: Error) => void): unknown
  closeAllConnections(): void
}

type CloseResult =
  | { kind: 'closed' }
  | { kind: 'failed'; error: unknown }
  | { kind: 'timeout' }

export function createGracefulShutdown(
  server: ShutdownServer,
  disconnectDatabase: () => Promise<unknown>,
  reportFailure: (failure: ShutdownFailure, error?: unknown) => void,
  timeoutMs = 10_000,
): () => Promise<void> {
  let shutdownPromise: Promise<void> | undefined

  return () => {
    if (!shutdownPromise) {
      shutdownPromise = runShutdown()
    }
    return shutdownPromise
  }

  async function runShutdown(): Promise<void> {
    let timeoutId: ReturnType<typeof setTimeout> | undefined
    const closeResult = await Promise.race<CloseResult>([
      new Promise<CloseResult>((resolve) => {
        try {
          server.close((error) => {
            resolve(error ? { kind: 'failed', error } : { kind: 'closed' })
          })
        } catch (error) {
          resolve({ kind: 'failed', error })
        }
      }),
      new Promise<CloseResult>((resolve) => {
        timeoutId = setTimeout(() => {
          try {
            server.closeAllConnections()
            resolve({ kind: 'timeout' })
          } catch (error) {
            resolve({ kind: 'failed', error })
          }
        }, timeoutMs)
      }),
    ]).finally(() => {
      if (timeoutId) {
        clearTimeout(timeoutId)
      }
    })

    if (closeResult.kind !== 'closed') {
      reportFailure(
        closeResult.kind === 'timeout' ? 'timeout' : 'server-close',
        closeResult.kind === 'failed' ? closeResult.error : undefined,
      )
      if (closeResult.kind === 'failed') {
        try {
          server.closeAllConnections()
        } catch (error) {
          reportFailure('server-close', error)
        }
      }
    }

    try {
      await disconnectDatabase()
    } catch (error) {
      reportFailure('database-close', error)
    }
  }
}
