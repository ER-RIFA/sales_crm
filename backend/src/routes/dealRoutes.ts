import { Router } from 'express'
import {
  createDealRecord,
  deleteDealRecord,
  getDealRecord,
  listDealRecords,
  updateDealRecord,
} from '../controllers/dealController.ts'
import { authenticate } from '../middleware/authenticate.ts'

export const dealRoutes = Router()

dealRoutes.post('/', authenticate, createDealRecord)
dealRoutes.get('/', authenticate, listDealRecords)
dealRoutes.get('/:dealId', authenticate, getDealRecord)
dealRoutes.patch('/:dealId', authenticate, updateDealRecord)
dealRoutes.delete('/:dealId', authenticate, deleteDealRecord)
