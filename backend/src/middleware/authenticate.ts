import type { NextFunction, Request, Response } from 'express'
import jwt, { type JwtPayload } from 'jsonwebtoken'
import mongoose from 'mongoose'
import { env } from '../config/env.ts'
import { User } from '../models/User.ts'
import { userRoleSchema } from '../validators/authValidators.ts'

function unauthorized(response: Response): void {
  response.status(401).json({ error: 'Authentication required.' })
}

export async function authenticate(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const authorization = request.header('authorization')
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]

  if (!token) {
    unauthorized(response)
    return
  }

  let payload: JwtPayload
  try {
    const verified = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] })
    if (typeof verified === 'string') {
      unauthorized(response)
      return
    }
    payload = verified
  } catch {
    unauthorized(response)
    return
  }

  const role = userRoleSchema.safeParse(payload.role)
  if (
    typeof payload.sub !== 'string' ||
    !mongoose.isValidObjectId(payload.sub) ||
    !role.success
  ) {
    unauthorized(response)
    return
  }

  try {
    const user = await User.findById(payload.sub).select('_id role')
    if (!user || user.role !== role.data) {
      unauthorized(response)
      return
    }

    request.auth = { userId: user._id.toString(), role: user.role }
    next()
  } catch (error) {
    next(error)
  }
}
