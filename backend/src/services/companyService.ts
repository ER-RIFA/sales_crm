import mongoose, { type ClientSession } from 'mongoose'
import { Company, type CompanyDocument } from '../models/Company.ts'
import { CompanyCollaborator } from '../models/CompanyCollaborator.ts'
import { User, type UserRole } from '../models/User.ts'
import { HttpError } from '../errors/HttpError.ts'
import type { SafeCollaborator } from '../types/collaboration.ts'
import { listSalesRepOptions, type SalesRepOption } from './userService.ts'
import type { AddCollaboratorInput } from '../validators/collaboratorValidators.ts'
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
  requiredPermission: 'VIEW' | 'EDIT' = 'VIEW',
): Promise<CompanyDocument> {
  validateCompanyId(companyId)
  const company = await Company.findById(companyId)

  if (!company) {
    throw new HttpError('Company not found.', 404)
  }

  if (auth.role === 'MANAGER') {
    return company
  }

  if (company.archivedAt !== null) {
    throw new HttpError('Company not found.', 404)
  }

  if (company.ownerSalesRep.toString() === auth.userId) {
    return company
  }

  const collaborator = await CompanyCollaborator.findOne({
    company: company._id,
    salesRep: auth.userId,
  }).select('permission')

  if (!collaborator) {
    throw new HttpError('Company not found.', 404)
  }

  if (requiredPermission === 'EDIT' && collaborator.permission !== 'EDIT') {
    throw new HttpError('You do not have permission to update this Company.', 403)
  }

  return company
}

async function findSalesRep(ownerSalesRepId: string, session?: ClientSession) {
  const query = User.findOne({
    _id: ownerSalesRepId,
    role: 'SALES_REP',
  }).select('_id')
  if (session) {
    query.session(session)
  }

  const salesRep = await query
  if (!salesRep) {
    throw new HttpError('Owner must be a valid sales representative.', 400)
  }

  return salesRep._id
}

export async function listCompanies(auth: CompanyAuth): Promise<SafeCompany[]> {
  const collaboratorCompanyIds =
    auth.role === 'MANAGER'
      ? []
      : await CompanyCollaborator.distinct('company', { salesRep: auth.userId })
  const filter =
    auth.role === 'MANAGER'
      ? {}
      : {
          archivedAt: null,
          $or: [
            { ownerSalesRep: auth.userId },
            { _id: { $in: collaboratorCompanyIds } },
          ],
        }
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
  const company = await findAccessibleCompany(companyId, auth, 'EDIT')

  if (auth.role !== 'MANAGER' && input.ownerSalesRepId) {
    throw new HttpError('Only managers can transfer company ownership.', 403)
  }

  const { ownerSalesRepId, ...companyFields } = input
  if (auth.role === 'MANAGER' && ownerSalesRepId) {
    const session = await mongoose.startSession()
    let updatedCompany: CompanyDocument | undefined
    try {
      await session.withTransaction(async () => {
        const currentCompany = await Company.findById(companyId).session(session)
        if (!currentCompany) {
          throw new HttpError('Company not found.', 404)
        }
        const newOwner = await findSalesRep(ownerSalesRepId, session)
        Object.assign(currentCompany, companyFields)
        currentCompany.ownerSalesRep = newOwner
        await currentCompany.save({ session })
        await CompanyCollaborator.deleteOne({
          company: currentCompany._id,
          salesRep: newOwner,
        }).session(session)
        updatedCompany = currentCompany
      })
    } finally {
      await session.endSession()
    }

    if (!updatedCompany) {
      throw new Error('Company ownership transfer did not complete.')
    }
    return toSafeCompany(updatedCompany)
  }

  Object.assign(company, companyFields)
  await company.save()
  return toSafeCompany(company)
}

async function findManageableCompany(
  companyId: string,
  auth: CompanyAuth,
  session?: ClientSession,
): Promise<CompanyDocument> {
  validateCompanyId(companyId)
  const query = Company.findById(companyId)
  if (session) {
    query.session(session)
  }
  const company = await query

  if (!company) {
    throw new HttpError('Company not found.', 404)
  }

  if (auth.role !== 'MANAGER') {
    if (company.archivedAt !== null) {
      throw new HttpError('Company not found.', 404)
    }
    if (company.ownerSalesRep.toString() === auth.userId) {
      return company
    }

    const collaborator = await CompanyCollaborator.exists({
      company: company._id,
      salesRep: auth.userId,
    })
    if (collaborator) {
      throw new HttpError('Only the Company owner or a Manager can manage collaborators.', 403)
    }
    throw new HttpError('Company not found.', 404)
  }

  return company
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  )
}

function toSafeCollaborator(
  collaborator: { salesRep: { toString(): string }; permission: 'VIEW' | 'EDIT' },
): SafeCollaborator {
  return {
    salesRepId: collaborator.salesRep.toString(),
    permission: collaborator.permission,
  }
}

export async function listCompanyCollaborators(
  companyId: string,
  auth: CompanyAuth,
): Promise<SafeCollaborator[]> {
  const company = await findAccessibleCompany(companyId, auth)
  const collaborators = await CompanyCollaborator.find({ company: company._id })
    .select('salesRep permission')
    .sort({ createdAt: 1 })
  return collaborators.map(toSafeCollaborator)
}

export async function listCompanyCollaboratorOptions(
  companyId: string,
  auth: CompanyAuth,
): Promise<SalesRepOption[]> {
  const company = await findManageableCompany(companyId, auth)
  const [collaboratorIds, users] = await Promise.all([
    CompanyCollaborator.distinct('salesRep', { company: company._id }),
    listSalesRepOptions(),
  ])
  const excludedIds = new Set([
    company.ownerSalesRep.toString().toLowerCase(),
    ...collaboratorIds.map((id) => id.toString().toLowerCase()),
  ])
  return users.filter((user) => !excludedIds.has(user.id.toLowerCase()))
}

export async function addCompanyCollaborator(
  companyId: string,
  input: AddCollaboratorInput,
  auth: CompanyAuth,
): Promise<SafeCollaborator> {
  validateCompanyId(companyId)
  if (!mongoose.isObjectIdOrHexString(input.salesRepId)) {
    throw new HttpError('Invalid Sales Rep ID.', 400)
  }

  const session = await mongoose.startSession()
  let addedCollaborator: SafeCollaborator | undefined
  try {
    await session.withTransaction(async () => {
      const company = await findManageableCompany(companyId, auth, session)
      const salesRep = await findSalesRep(input.salesRepId, session)
      if (company.ownerSalesRep.toString() === salesRep.toString()) {
        throw new HttpError('The Company owner cannot be a collaborator.', 409)
      }

      const lockFilter =
        auth.role === 'MANAGER'
          ? { _id: company._id, ownerSalesRep: { $ne: salesRep } }
          : {
              _id: company._id,
              ownerSalesRep: auth.userId,
              $and: [{ ownerSalesRep: { $ne: salesRep } }],
              archivedAt: null,
            }
      const lock = await Company.updateOne(
        lockFilter,
        { $inc: { __v: 1 } },
        { session, timestamps: false },
      )
      if (lock.modifiedCount !== 1) {
        throw new HttpError('The Company owner cannot be a collaborator.', 409)
      }

      const [collaborator] = await CompanyCollaborator.create(
        [{ company: company._id, salesRep, permission: input.permission }],
        { session },
      )
      addedCollaborator = toSafeCollaborator(collaborator)
    })
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new HttpError('This Sales Rep is already a Company collaborator.', 409)
    }
    throw error
  } finally {
    await session.endSession()
  }

  if (!addedCollaborator) {
    throw new Error('Company collaborator addition did not complete.')
  }
  return addedCollaborator
}

export async function removeCompanyCollaborator(
  companyId: string,
  salesRepId: string,
  auth: CompanyAuth,
): Promise<void> {
  const company = await findManageableCompany(companyId, auth)
  if (!mongoose.isObjectIdOrHexString(salesRepId)) {
    throw new HttpError('Invalid Sales Rep ID.', 400)
  }
  await CompanyCollaborator.deleteOne({ company: company._id, salesRep: salesRepId })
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
