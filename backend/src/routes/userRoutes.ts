import { Router } from 'express'
import { listSalesRepOptionsRecord } from '../controllers/userController.ts'
import { authenticate } from '../middleware/authenticate.ts'
import { authorizeRoles } from '../middleware/authorize.ts'

export const userRoutes = Router()

userRoutes.get(
  '/sales-reps',
  authenticate,
  authorizeRoles('MANAGER'),
  listSalesRepOptionsRecord,
)
