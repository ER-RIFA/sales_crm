import type { Request, Response } from 'express'
import rateLimit from 'express-rate-limit'

const rateLimitHandler = (_request: Request, response: Response): void => {
  response.status(429).json({
    error: 'Too many authentication attempts. Please try again later.',
  })
}

export const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
})

export const registerRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
})
