import { Router } from 'express'
import { getCurrentUser, loginUser, registerUser } from '../controllers/authController.ts'
import { authenticate } from '../middleware/authenticate.ts'
import { loginRateLimit, registerRateLimit } from '../middleware/authRateLimit.ts'

export const authRoutes = Router()

authRoutes.post('/register', registerRateLimit, registerUser)
authRoutes.post('/login', loginRateLimit, loginUser)
authRoutes.get('/me', authenticate, getCurrentUser)
