import type { UserRole } from '../models/User.ts'

declare global {
  namespace Express {
    interface Request {
      auth?: {
        userId: string
        role: UserRole
      }
    }
  }
}

export {}
