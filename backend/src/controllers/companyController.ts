import type { Request, Response } from 'express'
import { HttpError } from '../errors/HttpError.ts'
import {
  archiveCompany,
  createCompany,
  getCompany,
  listCompanies,
  restoreCompany,
  updateCompany,
} from '../services/companyService.ts'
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
