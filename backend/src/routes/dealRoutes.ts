import { Router } from 'express'
import {
  addDealCollaboratorRecord,
  addDealNoteRecord,
  bulkAdvanceDealsRecord,
  bulkReassignDealsRecord,
  createDealRecord,
  deleteDealRecord,
  exportDealsCsvRecord,
  getDealRecord,
  listDealCollaboratorRecords,
  listDealCollaboratorOptionsRecord,
  listDealActivityFeedRecords,
  listDealActivityRecords,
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
dealRoutes.get('/activity', authenticate, listDealActivityFeedRecords)
dealRoutes.post(
  '/bulk/reassign',
  authenticate,
  authorizeRoles('MANAGER'),
  bulkReassignDealsRecord,
)
dealRoutes.post('/bulk/stage', authenticate, bulkAdvanceDealsRecord)
dealRoutes.get('/export.csv', authenticate, exportDealsCsvRecord)
dealRoutes.get('/:dealId/collaborators', authenticate, listDealCollaboratorRecords)
dealRoutes.post('/:dealId/notes', authenticate, addDealNoteRecord)
dealRoutes.get('/:dealId/activity', authenticate, listDealActivityRecords)
dealRoutes.post('/:dealId/collaborators', authenticate, addDealCollaboratorRecord)
dealRoutes.delete(
  '/:dealId/collaborators/:salesRepId',
  authenticate,
  removeDealCollaboratorRecord,
)
dealRoutes.get(
  '/:dealId/collaborator-options',
  authenticate,
  listDealCollaboratorOptionsRecord,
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
