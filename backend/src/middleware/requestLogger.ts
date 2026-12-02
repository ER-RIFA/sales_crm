import { randomUUID } from 'node:crypto'
import type { RequestHandler } from 'express'

export const requestLogger: RequestHandler = (request, response, next) => {
  const requestId = randomUUID()
  const startedAt = process.hrtime.bigint()

  response.locals.requestId = requestId
  response.setHeader('X-Request-Id', requestId)
  response.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000
    console.log(JSON.stringify({
      event: 'http_request',
      timestamp: new Date().toISOString(),
      level: response.statusCode >= 500 ? 'error' : response.statusCode >= 400 ? 'warn' : 'info',
      requestId,
      method: request.method,
      path: request.path.slice(0, 256),
      status: response.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
    }))
  })

  next()
}
