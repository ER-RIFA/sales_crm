import { Router } from 'express'
import {
  dismissPastDueAlertRecord,
  getPastDueAlertsRecord,
} from '../controllers/alertController.ts'
import { authenticate } from '../middleware/authenticate.ts'

export const alertRoutes = Router()

alertRoutes.get('/past-due', authenticate, getPastDueAlertsRecord)
alertRoutes.post('/past-due/:dealId/dismiss', authenticate, dismissPastDueAlertRecord)
