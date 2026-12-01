import type { Request, Response } from 'express'
import { HttpError } from '../errors/HttpError.ts'
import {
  archiveCompany,
  addCompanyCollaborator,
  createCompany,
  getCompany,
  listCompanyCollaborators,
  listCompanyCollaboratorOptions,
  listCompanies,
  removeCompanyCollaborator,
  restoreCompany,
  updateCompany,
} from '../services/companyService.ts'
import { addCollaboratorSchema } from '../validators/collaboratorValidators.ts'
import {
  createCompanySchema,
  updateCompanySchema,
} from '../validators/companyValidators.ts'

function validationDetails(issues: Array<{ path: PropertyKey[]; message: string }>) {
  return issues.map((issue) => ({
    field: issue.path.map(String).join('.'),
    message: issue.message,
  }))
}

function getAuth(request: Request) {
  if (!request.auth) {
    throw new HttpError('Authentication required.', 401)
  }
  return request.auth
}

function getCompanyId(request: Request): string {
  const { companyId } = request.params
  if (typeof companyId !== 'string') {
    throw new HttpError('Invalid company ID.', 400)
  }
  return companyId
}

export async function createCompanyRecord(request: Request, response: Response): Promise<void> {
  const parsed = createCompanySchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({
      error: 'Invalid company details.',
      details: validationDetails(parsed.error.issues),
    })
    return
  }

  const company = await createCompany(parsed.data, getAuth(request))
  response.status(201).json({ company })
}

export async function listCompanyRecords(request: Request, response: Response): Promise<void> {
  const companies = await listCompanies(getAuth(request))
  response.json({ companies })
}

export async function getCompanyRecord(request: Request, response: Response): Promise<void> {
  const company = await getCompany(getCompanyId(request), getAuth(request))
  response.json({ company })
}

export async function updateCompanyRecord(request: Request, response: Response): Promise<void> {
  const parsed = updateCompanySchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({
      error: 'Invalid company details.',
      details: validationDetails(parsed.error.issues),
    })
    return
  }

  const company = await updateCompany(
    getCompanyId(request),
    parsed.data,
    getAuth(request),
  )
  response.json({ company })
}

export async function archiveCompanyRecord(request: Request, response: Response): Promise<void> {
  const company = await archiveCompany(getCompanyId(request))
  response.json({ company })
}

export async function restoreCompanyRecord(request: Request, response: Response): Promise<void> {
  const company = await restoreCompany(getCompanyId(request))
  response.json({ company })
}

export async function listCompanyCollaboratorRecords(
  request: Request,
  response: Response,
): Promise<void> {
  const collaborators = await listCompanyCollaborators(getCompanyId(request), getAuth(request))
  response.json({ collaborators })
}

export async function listCompanyCollaboratorOptionsRecord(
  request: Request,
  response: Response,
): Promise<void> {
  const users = await listCompanyCollaboratorOptions(getCompanyId(request), getAuth(request))
  response.json({ users })
}

export async function addCompanyCollaboratorRecord(
  request: Request,
  response: Response,
): Promise<void> {
  const parsed = addCollaboratorSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({
      error: 'Invalid collaborator details.',
      details: validationDetails(parsed.error.issues),
    })
    return
  }

  const collaborator = await addCompanyCollaborator(
    getCompanyId(request),
    parsed.data,
    getAuth(request),
  )
  response.status(201).json({ collaborator })
}

export async function removeCompanyCollaboratorRecord(
  request: Request,
  response: Response,
): Promise<void> {
  const { salesRepId } = request.params
  if (typeof salesRepId !== 'string') {
    throw new HttpError('Invalid Sales Rep ID.', 400)
  }
  await removeCompanyCollaborator(getCompanyId(request), salesRepId, getAuth(request))
  response.sendStatus(204)
}
