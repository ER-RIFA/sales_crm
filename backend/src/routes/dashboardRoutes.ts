import { Router } from 'express'
import { getDashboardRecord } from '../controllers/dashboardController.ts'
import { authenticate } from '../middleware/authenticate.ts'

export const dashboardRoutes = Router()

dashboardRoutes.get('/', authenticate, getDashboardRecord)
