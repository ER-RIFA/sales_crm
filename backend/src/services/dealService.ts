import mongoose, { Types } from 'mongoose'
import { Company } from '../models/Company.ts'
import { Deal, type DealDocument } from '../models/Deal.ts'
import { User, type UserRole } from '../models/User.ts'
import { HttpError } from '../errors/HttpError.ts'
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

async function findAccessibleDeal(dealId: string, auth: DealAuth): Promise<DealDocument> {
  validateDealId(dealId)
  const deal = await Deal.findById(dealId)

  if (!deal) {
    throw new HttpError('Deal not found.', 404)
  }

  if (auth.role !== 'MANAGER' && deal.ownerSalesRep.toString() !== auth.userId) {
    throw new HttpError('Deal not found.', 404)
  }

  return deal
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

async function findAvailableCompany(companyId: string, auth: DealAuth) {
  if (!mongoose.isObjectIdOrHexString(companyId)) {
    throw new HttpError('Invalid company ID.', 400)
  }

  const company = await Company.findById(companyId).select('_id ownerSalesRep archivedAt')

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
  const filter = auth.role === 'MANAGER' ? {} : { ownerSalesRep: auth.userId }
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
  const deal = await findAccessibleDeal(dealId, auth)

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
  await deal.deleteOne()
}
