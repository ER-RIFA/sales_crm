import express, { type ErrorRequestHandler } from 'express'
import helmet from 'helmet'
import { authRoutes } from './routes/authRoutes.ts'
import { companyRoutes } from './routes/companyRoutes.ts'
import { dealRoutes } from './routes/dealRoutes.ts'
import { dashboardRoutes } from './routes/dashboardRoutes.ts'
import { alertRoutes } from './routes/alertRoutes.ts'
import { userRoutes } from './routes/userRoutes.ts'
import { HttpError } from './errors/HttpError.ts'
import { requestLogger } from './middleware/requestLogger.ts'

export const app = express()

function logApiError(error: unknown, status: number, requestId: unknown): void {
  console.error(JSON.stringify({
    event: 'api_error',
    requestId,
    status,
    errorType: error instanceof Error ? error.name : 'UnknownError',
  }))
}

app.set('trust proxy', process.env.RENDER === 'true' ? 1 : false)
app.use(helmet({ contentSecurityPolicy: false }))
app.use(requestLogger)

app.use((request, response, next) => {
  const origin = request.headers.origin
  const frontendUrl = process.env.FRONTEND_URL

  if (origin && origin === frontendUrl) {
    response.setHeader('Access-Control-Allow-Origin', origin)
    response.setHeader('Vary', 'Origin')
    response.setHeader(
      'Access-Control-Allow-Methods',
      'GET, POST, PATCH, DELETE, OPTIONS',
    )
    response.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization',
    )
  }

  if (request.method === 'OPTIONS') {
    response.sendStatus(204)
    return
  }

  next()
})

app.use(express.json({ limit: '16kb' }))

app.get('/api/health', (_request, response) => {
  response.json({ status: 'ok' })
})

app.use('/api/auth', authRoutes)
app.use('/api/companies', companyRoutes)
app.use('/api/deals', dealRoutes)
app.use('/api/dashboard', dashboardRoutes)
app.use('/api/alerts', alertRoutes)
app.use('/api/users', userRoutes)

const errorHandler: ErrorRequestHandler = (error, _request, response, next) => {
  if (response.headersSent) {
    next(error)
    return
  }

  if (error instanceof HttpError) {
    if (error.statusCode >= 500) {
      logApiError(error, error.statusCode, response.locals.requestId)
    }
    response.status(error.statusCode).json({ error: error.message })
    return
  }

  if (
    error instanceof SyntaxError &&
    'type' in error &&
    error.type === 'entity.parse.failed'
  ) {
    response.status(400).json({ error: 'Request body must be valid JSON.' })
    return
  }

  logApiError(error, 500, response.locals.requestId)
  response.status(500).json({ error: 'Internal server error.' })
}

app.use(errorHandler)
