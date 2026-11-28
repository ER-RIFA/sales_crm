import mongoose, { Types, type ClientSession } from 'mongoose'
import { Company } from '../models/Company.ts'
import { Deal, type DealDocument } from '../models/Deal.ts'
import { DealCollaborator } from '../models/DealCollaborator.ts'
import { User, type UserRole } from '../models/User.ts'
import { HttpError } from '../errors/HttpError.ts'
import type { SafeCollaborator } from '../types/collaboration.ts'
import type { AddCollaboratorInput } from '../validators/collaboratorValidators.ts'
import type { CreateDealInput, UpdateDealInput } from '../validators/dealValidators.ts'

interface DealAuth {
  userId: string
  role: UserRole
}

export interface SafeDeal {
  id: string
  title: string
  value: string
  expectedCloseDate: Date
  ownerSalesRepId: string
  companyId: string
  createdAt: Date
  updatedAt: Date
}

function toSafeDeal(deal: DealDocument): SafeDeal {
  return {
    id: deal._id.toString(),
    title: deal.title,
    value: deal.value.toString(),
    expectedCloseDate: deal.expectedCloseDate,
    ownerSalesRepId: deal.ownerSalesRep.toString(),
    companyId: deal.company.toString(),
    createdAt: deal.createdAt,
    updatedAt: deal.updatedAt,
  }
}

function validateDealId(dealId: string): void {
  if (!mongoose.isObjectIdOrHexString(dealId)) {
    throw new HttpError('Invalid deal ID.', 400)
  }
}

async function findAccessibleDeal(
  dealId: string,
  auth: DealAuth,
  requiredPermission: 'VIEW' | 'EDIT' = 'VIEW',
): Promise<DealDocument> {
  validateDealId(dealId)
  const deal = await Deal.findById(dealId)

  if (!deal) {
    throw new HttpError('Deal not found.', 404)
  }

  if (auth.role === 'MANAGER' || deal.ownerSalesRep.toString() === auth.userId) {
    return deal
  }

  const collaborator = await DealCollaborator.findOne({
    deal: deal._id,
    salesRep: auth.userId,
  }).select('permission')

  if (!collaborator) {
    throw new HttpError('Deal not found.', 404)
  }

  if (requiredPermission === 'EDIT' && collaborator.permission !== 'EDIT') {
    throw new HttpError('You do not have permission to update this Deal.', 403)
  }

  return deal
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

async function findAvailableCompany(
  companyId: string,
  auth: DealAuth,
  session?: ClientSession,
) {
  if (!mongoose.isObjectIdOrHexString(companyId)) {
    throw new HttpError('Invalid company ID.', 400)
  }

  const query = Company.findById(companyId).select('_id ownerSalesRep archivedAt')
  if (session) {
    query.session(session)
  }
  const company = await query

  if (!company) {
    throw new HttpError('Company not found.', 404)
  }

  if (auth.role !== 'MANAGER' && company.ownerSalesRep.toString() !== auth.userId) {
    throw new HttpError('Company not found.', 404)
  }

  if (company.archivedAt) {
    throw new HttpError('Deals cannot be associated with an archived company.', 409)
  }

  return company._id
}

function decimal128(value: string): Types.Decimal128 {
  return Types.Decimal128.fromString(value)
}

export async function listDeals(auth: DealAuth): Promise<SafeDeal[]> {
  const collaboratorDealIds =
    auth.role === 'MANAGER'
      ? []
      : await DealCollaborator.distinct('deal', { salesRep: auth.userId })
  const filter =
    auth.role === 'MANAGER'
      ? {}
      : {
          $or: [
            { ownerSalesRep: auth.userId },
            { _id: { $in: collaboratorDealIds } },
          ],
        }
  const deals = await Deal.find(filter)
  return deals.map(toSafeDeal)
}

export async function getDeal(dealId: string, auth: DealAuth): Promise<SafeDeal> {
  return toSafeDeal(await findAccessibleDeal(dealId, auth))
}

export async function createDeal(
  input: CreateDealInput,
  auth: DealAuth,
): Promise<SafeDeal> {
  let ownerSalesRepId: string

  if (auth.role === 'MANAGER') {
    if (!input.ownerSalesRepId) {
      throw new HttpError('Managers must assign an owning sales representative.', 400)
    }
    ownerSalesRepId = input.ownerSalesRepId
  } else {
    if (input.ownerSalesRepId) {
      throw new HttpError('Sales representatives cannot assign deal ownership.', 403)
    }
    ownerSalesRepId = auth.userId
  }

  const ownerSalesRep = await findSalesRep(ownerSalesRepId)
  const company = await findAvailableCompany(input.companyId, auth)
  const deal = await Deal.create({
    title: input.title,
    value: decimal128(input.value),
    expectedCloseDate: input.expectedCloseDate,
    ownerSalesRep,
    company,
  })

  return toSafeDeal(deal)
}

export async function updateDeal(
  dealId: string,
  input: UpdateDealInput,
  auth: DealAuth,
): Promise<SafeDeal> {
  if (auth.role === 'MANAGER' && input.ownerSalesRepId) {
    validateDealId(dealId)
    const newOwnerSalesRepId = input.ownerSalesRepId
    const session = await mongoose.startSession()
    let updatedDeal: DealDocument | undefined
    try {
      await session.withTransaction(async () => {
        const currentDeal = await Deal.findById(dealId).session(session)
        if (!currentDeal) {
          throw new HttpError('Deal not found.', 404)
        }
        const company = input.companyId
          ? await findAvailableCompany(input.companyId, auth, session)
          : undefined
        const newOwner = await findSalesRep(newOwnerSalesRepId, session)
        const { companyId, ownerSalesRepId, value, ...dealFields } = input
        Object.assign(currentDeal, dealFields)
        if (value !== undefined) {
          currentDeal.value = decimal128(value)
        }
        if (company !== undefined) {
          currentDeal.company = company
        }
        currentDeal.ownerSalesRep = newOwner
        await currentDeal.save({ session })
        await DealCollaborator.deleteOne({
          deal: currentDeal._id,
          salesRep: newOwner,
        }).session(session)
        updatedDeal = currentDeal
      })
    } finally {
      await session.endSession()
    }

    if (!updatedDeal) {
      throw new Error('Deal ownership transfer did not complete.')
    }
    return toSafeDeal(updatedDeal)
  }

  const deal = await findAccessibleDeal(dealId, auth, 'EDIT')

  if (auth.role !== 'MANAGER' && input.ownerSalesRepId) {
    throw new HttpError('Only managers can transfer deal ownership.', 403)
  }

  const company = input.companyId
    ? await findAvailableCompany(input.companyId, auth)
    : undefined
  const ownerSalesRep =
    auth.role === 'MANAGER' && input.ownerSalesRepId
      ? await findSalesRep(input.ownerSalesRepId)
      : undefined
  const { companyId, ownerSalesRepId, value, ...dealFields } = input

  Object.assign(deal, dealFields)
  if (value !== undefined) {
    deal.value = decimal128(value)
  }
  if (company !== undefined) {
    deal.company = company
  }
  if (ownerSalesRep !== undefined) {
    deal.ownerSalesRep = ownerSalesRep
  }

  await deal.save()
  return toSafeDeal(deal)
}

export async function deleteDeal(dealId: string, auth: DealAuth): Promise<void> {
  const deal = await findAccessibleDeal(dealId, auth)
  if (auth.role !== 'MANAGER' && deal.ownerSalesRep.toString() !== auth.userId) {
    throw new HttpError('Deal not found.', 404)
  }

  const session = await mongoose.startSession()
  try {
    await session.withTransaction(async () => {
      const filter =
        auth.role === 'MANAGER'
          ? { _id: deal._id }
          : { _id: deal._id, ownerSalesRep: auth.userId }
      const deleted = await Deal.deleteOne(filter).session(session)
      if (deleted.deletedCount !== 1) {
        throw new HttpError('Deal not found.', 404)
      }
      await DealCollaborator.deleteMany({ deal: deal._id }).session(session)
    })
  } finally {
    await session.endSession()
  }
}

async function findManageableDeal(
  dealId: string,
  auth: DealAuth,
  session?: ClientSession,
): Promise<DealDocument> {
  validateDealId(dealId)
  const query = Deal.findById(dealId)
  if (session) {
    query.session(session)
  }
  const deal = await query

  if (!deal) {
    throw new HttpError('Deal not found.', 404)
  }

  if (auth.role !== 'MANAGER' && deal.ownerSalesRep.toString() !== auth.userId) {
    const collaborator = await DealCollaborator.exists({
      deal: deal._id,
      salesRep: auth.userId,
    })
    if (collaborator) {
      throw new HttpError('Only the Deal owner or a Manager can manage collaborators.', 403)
    }
    throw new HttpError('Deal not found.', 404)
  }

  return deal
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

export async function listDealCollaborators(
  dealId: string,
  auth: DealAuth,
): Promise<SafeCollaborator[]> {
  const deal = await findAccessibleDeal(dealId, auth)
  const collaborators = await DealCollaborator.find({ deal: deal._id })
    .select('salesRep permission')
    .sort({ createdAt: 1 })
  return collaborators.map(toSafeCollaborator)
}

export async function addDealCollaborator(
  dealId: string,
  input: AddCollaboratorInput,
  auth: DealAuth,
): Promise<SafeCollaborator> {
  validateDealId(dealId)
  if (!mongoose.isObjectIdOrHexString(input.salesRepId)) {
    throw new HttpError('Invalid Sales Rep ID.', 400)
  }

  const session = await mongoose.startSession()
  let addedCollaborator: SafeCollaborator | undefined
  try {
    await session.withTransaction(async () => {
      const deal = await findManageableDeal(dealId, auth, session)
      const salesRep = await findSalesRep(input.salesRepId, session)
      if (deal.ownerSalesRep.toString() === salesRep.toString()) {
        throw new HttpError('The Deal owner cannot be a collaborator.', 409)
      }

      const lockFilter =
        auth.role === 'MANAGER'
          ? { _id: deal._id, ownerSalesRep: { $ne: salesRep } }
          : {
              _id: deal._id,
              ownerSalesRep: auth.userId,
              $and: [{ ownerSalesRep: { $ne: salesRep } }],
            }
      const lock = await Deal.updateOne(
        lockFilter,
        { $inc: { __v: 1 } },
        { session, timestamps: false },
      )
      if (lock.modifiedCount !== 1) {
        throw new HttpError('The Deal owner cannot be a collaborator.', 409)
      }

      const [collaborator] = await DealCollaborator.create(
        [{ deal: deal._id, salesRep, permission: input.permission }],
        { session },
      )
      addedCollaborator = toSafeCollaborator(collaborator)
    })
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new HttpError('This Sales Rep is already a Deal collaborator.', 409)
    }
    throw error
  } finally {
    await session.endSession()
  }

  if (!addedCollaborator) {
    throw new Error('Deal collaborator addition did not complete.')
  }
  return addedCollaborator
}

export async function removeDealCollaborator(
  dealId: string,
  salesRepId: string,
  auth: DealAuth,
): Promise<void> {
  const deal = await findManageableDeal(dealId, auth)
  if (!mongoose.isObjectIdOrHexString(salesRepId)) {
    throw new HttpError('Invalid Sales Rep ID.', 400)
  }
  await DealCollaborator.deleteOne({ deal: deal._id, salesRep: salesRepId })
}
