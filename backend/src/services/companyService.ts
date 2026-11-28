import mongoose from 'mongoose'
import { Company, type CompanyDocument } from '../models/Company.ts'
import { User, type UserRole } from '../models/User.ts'
import { HttpError } from '../errors/HttpError.ts'
import type {
  CreateCompanyInput,
  UpdateCompanyInput,
} from '../validators/companyValidators.ts'

interface CompanyAuth {
  userId: string
  role: UserRole
}

export interface SafeCompany {
  id: string
  name: string
  industry: string
  website: string
  ownerSalesRepId: string
  archivedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

function toSafeCompany(company: CompanyDocument): SafeCompany {
  return {
    id: company._id.toString(),
    name: company.name,
    industry: company.industry,
    website: company.website,
    ownerSalesRepId: company.ownerSalesRep.toString(),
    archivedAt: company.archivedAt,
    createdAt: company.createdAt,
    updatedAt: company.updatedAt,
  }
}

function validateCompanyId(companyId: string): void {
  if (!mongoose.isObjectIdOrHexString(companyId)) {
    throw new HttpError('Invalid company ID.', 400)
  }
}

async function findAccessibleCompany(
  companyId: string,
  auth: CompanyAuth,
): Promise<CompanyDocument> {
  validateCompanyId(companyId)
  const company = await Company.findById(companyId)

  if (!company) {
    throw new HttpError('Company not found.', 404)
  }

  if (
    auth.role !== 'MANAGER' &&
    (company.ownerSalesRep.toString() !== auth.userId || company.archivedAt !== null)
  ) {
    throw new HttpError('Company not found.', 404)
  }

  return company
}

async function findSalesRep(ownerSalesRepId: string) {
  const salesRep = await User.findOne({
    _id: ownerSalesRepId,
    role: 'SALES_REP',
  }).select('_id')

  if (!salesRep) {
    throw new HttpError('Owner must be a valid sales representative.', 400)
  }

  return salesRep._id
}

export async function listCompanies(auth: CompanyAuth): Promise<SafeCompany[]> {
  const filter =
    auth.role === 'MANAGER'
      ? {}
      : { ownerSalesRep: auth.userId, archivedAt: null }
  const companies = await Company.find(filter).sort({ updatedAt: -1 })
  return companies.map(toSafeCompany)
}

export async function getCompany(
  companyId: string,
  auth: CompanyAuth,
): Promise<SafeCompany> {
  return toSafeCompany(await findAccessibleCompany(companyId, auth))
}

export async function createCompany(
  input: CreateCompanyInput,
  auth: CompanyAuth,
): Promise<SafeCompany> {
  let ownerSalesRepId: string

  if (auth.role === 'MANAGER') {
    if (!input.ownerSalesRepId) {
      throw new HttpError('Managers must assign an owning sales representative.', 400)
    }
    ownerSalesRepId = input.ownerSalesRepId
  } else {
    if (input.ownerSalesRepId) {
      throw new HttpError('Sales representatives cannot assign company ownership.', 403)
    }
    ownerSalesRepId = auth.userId
  }

  const ownerSalesRep = await findSalesRep(ownerSalesRepId)
  const company = await Company.create({
    name: input.name,
    industry: input.industry,
    website: input.website,
    ownerSalesRep,
  })

  return toSafeCompany(company)
}

export async function updateCompany(
  companyId: string,
  input: UpdateCompanyInput,
  auth: CompanyAuth,
): Promise<SafeCompany> {
  const company = await findAccessibleCompany(companyId, auth)

  if (auth.role !== 'MANAGER' && input.ownerSalesRepId) {
    throw new HttpError('Only managers can transfer company ownership.', 403)
  }

  const { ownerSalesRepId, ...companyFields } = input
  Object.assign(company, companyFields)

  if (auth.role === 'MANAGER' && ownerSalesRepId) {
    company.ownerSalesRep = await findSalesRep(ownerSalesRepId)
  }

  await company.save()
  return toSafeCompany(company)
}

export async function archiveCompany(companyId: string): Promise<SafeCompany> {
  validateCompanyId(companyId)
  const company = await Company.findById(companyId)

  if (!company) {
    throw new HttpError('Company not found.', 404)
  }

  if (!company.archivedAt) {
    company.archivedAt = new Date()
    await company.save()
  }

  return toSafeCompany(company)
}

export async function restoreCompany(companyId: string): Promise<SafeCompany> {
  validateCompanyId(companyId)
  const company = await Company.findById(companyId)

  if (!company) {
    throw new HttpError('Company not found.', 404)
  }

  if (company.archivedAt) {
    company.archivedAt = null
    await company.save()
  }

  return toSafeCompany(company)
}
