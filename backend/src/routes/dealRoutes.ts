import { Router } from 'express'
import {
  addDealCollaboratorRecord,
  createDealRecord,
  deleteDealRecord,
  getDealRecord,
  listDealCollaboratorRecords,
  listDealRecords,
  removeDealCollaboratorRecord,
  reopenDealRecord,
  transitionDealStageRecord,
  updateDealRecord,
} from '../controllers/dealController.ts'
import { authenticate } from '../middleware/authenticate.ts'
import { authorizeRoles } from '../middleware/authorize.ts'

export const dealRoutes = Router()

dealRoutes.post('/', authenticate, createDealRecord)
dealRoutes.get('/', authenticate, listDealRecords)
dealRoutes.get('/:dealId/collaborators', authenticate, listDealCollaboratorRecords)
dealRoutes.post('/:dealId/collaborators', authenticate, addDealCollaboratorRecord)
dealRoutes.delete(
  '/:dealId/collaborators/:salesRepId',
  authenticate,
  removeDealCollaboratorRecord,
)
dealRoutes.get('/:dealId', authenticate, getDealRecord)
dealRoutes.post(
  '/:dealId/reopen',
  authenticate,
  authorizeRoles('MANAGER'),
  reopenDealRecord,
)
dealRoutes.patch('/:dealId/stage', authenticate, transitionDealStageRecord)
dealRoutes.patch('/:dealId', authenticate, updateDealRecord)
dealRoutes.delete('/:dealId', authenticate, deleteDealRecord)
