import { Router } from 'express'
import {
  archiveCompanyRecord,
  createCompanyRecord,
  getCompanyRecord,
  listCompanyRecords,
  restoreCompanyRecord,
  updateCompanyRecord,
} from '../controllers/companyController.ts'
import { authenticate } from '../middleware/authenticate.ts'
import { authorizeRoles } from '../middleware/authorize.ts'

export const companyRoutes = Router()

companyRoutes.post('/', authenticate, createCompanyRecord)
companyRoutes.get('/', authenticate, listCompanyRecords)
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
