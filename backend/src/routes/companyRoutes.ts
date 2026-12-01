import { Router } from 'express'
import {
  addCompanyCollaboratorRecord,
  archiveCompanyRecord,
  createCompanyRecord,
  getCompanyRecord,
  listCompanyCollaboratorRecords,
  listCompanyCollaboratorOptionsRecord,
  listCompanyRecords,
  removeCompanyCollaboratorRecord,
  restoreCompanyRecord,
  updateCompanyRecord,
} from '../controllers/companyController.ts'
import { authenticate } from '../middleware/authenticate.ts'
import { authorizeRoles } from '../middleware/authorize.ts'

export const companyRoutes = Router()

companyRoutes.post('/', authenticate, createCompanyRecord)
companyRoutes.get('/', authenticate, listCompanyRecords)
companyRoutes.get('/:companyId/collaborators', authenticate, listCompanyCollaboratorRecords)
companyRoutes.get(
  '/:companyId/collaborator-options',
  authenticate,
  listCompanyCollaboratorOptionsRecord,
)
companyRoutes.post('/:companyId/collaborators', authenticate, addCompanyCollaboratorRecord)
companyRoutes.delete(
  '/:companyId/collaborators/:salesRepId',
  authenticate,
  removeCompanyCollaboratorRecord,
)
companyRoutes.get('/:companyId', authenticate, getCompanyRecord)
companyRoutes.patch('/:companyId', authenticate, updateCompanyRecord)
companyRoutes.post(
  '/:companyId/archive',
  authenticate,
  authorizeRoles('MANAGER'),
  archiveCompanyRecord,
)
companyRoutes.post(
  '/:companyId/restore',
  authenticate,
  authorizeRoles('MANAGER'),
  restoreCompanyRecord,
)
