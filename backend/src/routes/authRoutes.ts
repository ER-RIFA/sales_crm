import { Router } from 'express'
import { getCurrentUser, loginUser, registerUser } from '../controllers/authController.ts'
import { authenticate } from '../middleware/authenticate.ts'

export const authRoutes = Router()

authRoutes.post('/register', registerUser)
authRoutes.post('/login', loginUser)
authRoutes.get('/me', authenticate, getCurrentUser)
