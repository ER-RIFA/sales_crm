import type { NextFunction, Request, Response } from 'express'
import type { UserRole } from '../models/User.ts'

export function authorizeRoles(...allowedRoles: UserRole[]) {
  return (request: Request, response: Response, next: NextFunction): void => {
    if (!request.auth) {
      response.status(401).json({ error: 'Authentication required.' })
      return
    }

    if (!allowedRoles.includes(request.auth.role)) {
      response.status(403).json({ error: 'You do not have permission to access this resource.' })
      return
    }

    next()
  }
}
