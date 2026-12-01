import mongoose, { Types, type ClientSession, type PipelineStage } from 'mongoose'
import { Company } from '../models/Company.ts'
import { Deal, type DealDocument } from '../models/Deal.ts'
import { DealActivity, type DealActivityDocument } from '../models/DealActivity.ts'
import { DealCollaborator } from '../models/DealCollaborator.ts'
import { User, type UserRole } from '../models/User.ts'
import { HttpError } from '../errors/HttpError.ts'
import { addDealVisibilityStages } from './dealVisibility.ts'
import {
  listSalesRepOptions,
  type SalesRepOption,
} from './userService.ts'
import type { SafeCollaborator } from '../types/collaboration.ts'
import type { DealActivityType } from '../types/dealActivity.ts'
import {
  DEAL_STAGES,
  type DealStage,
  type DealStageTransitionError,
  validateDealStageTransition,
} from '../types/dealLifecycle.ts'
import { calculateWeightedDealValue } from './weightedPipeline.ts'
import type { AddCollaboratorInput } from '../validators/collaboratorValidators.ts'
import type {
  AddDealNoteInput,
  BulkAdvanceDealsInput,
  BulkReassignDealsInput,
  CreateDealInput,
  ListDealActivityQuery,
  ListDealsQuery,
  TransitionDealStageInput,
  UpdateDealInput,
} from '../validators/dealValidators.ts'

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
  stage: DealStage
  stageBeforeClosure: DealStage | null
  createdAt: Date
  updatedAt: Date
}

export interface SafeDealListItem extends SafeDeal {
  companyName: string | null
}

export interface BulkDealSuccess {
  dealId: string
  status: 'succeeded'
  changed: boolean
  deal: SafeDeal
}

export interface BulkDealRejection {
  dealId: string
  status: 'rejected'
  error: { statusCode: number; message: string }
}

export type BulkDealItemResult = BulkDealSuccess | BulkDealRejection

export interface BulkDealResult {
  results: BulkDealItemResult[]
  summary: { successCount: number; rejectionCount: number }
}

interface DealResponseFields {
  _id: Types.ObjectId
  title: string
  value: Types.Decimal128
  expectedCloseDate: Date
  ownerSalesRep: Types.ObjectId
  company: Types.ObjectId
  stage: unknown
  stageBeforeClosure: unknown
  createdAt: Date
  updatedAt: Date
}

interface DealDiscoveryRow extends DealResponseFields {
  companyName: string | null
}

interface DealDiscoveryFacet {
  deals: DealDiscoveryRow[]
  total: Array<{ count: number }>
}

interface DealExportRow {
  _id: Types.ObjectId
  title: string
  value: Types.Decimal128
  expectedCloseDate: Date
  ownerSalesRep: Types.ObjectId
  companyName: string | null
  stage: unknown
}

export interface SafeDealActivity {
  id: string
  dealId: string
  actor: { id: string; name: string | null }
  type: DealActivityType
  fromStage: DealStage | null
  toStage: DealStage | null
  reason: string | null
  note: string | null
  previousOwnerId: string | null
  newOwnerId: string | null
  createdAt: Date
}

export interface SafeDealActivityListItem extends SafeDealActivity {
  dealTitle: string
  ownerSalesRepId: string
  companyName: string | null
}

interface DealActivityListRow {
  activityId: Types.ObjectId
  dealId: Types.ObjectId
  dealTitle: string
  ownerSalesRepId: Types.ObjectId
  companyName: string | null
  actorId: Types.ObjectId
  actorName: string | null
  type: DealActivityType
  fromStage: DealStage | null
  toStage: DealStage | null
  reason: string | null
  note: string | null
  previousOwnerId: Types.ObjectId | null
  newOwnerId: Types.ObjectId | null
  createdAt: Date
}

interface DealActivityListFacet {
  activities: DealActivityListRow[]
  total: Array<{ count: number }>
}

function toSafeDealActivity(
  activity: DealActivityDocument,
  actorName: string | null,
): SafeDealActivity {
  return {
    id: activity._id.toString(),
    dealId: activity.deal.toString(),
    actor: { id: activity.actor.toString(), name: actorName },
    type: activity.type,
    fromStage: activity.fromStage,
    toStage: activity.toStage,
    reason: activity.reason,
    note: activity.note,
    previousOwnerId: activity.previousOwner?.toString() ?? null,
    newOwnerId: activity.newOwner?.toString() ?? null,
    createdAt: activity.createdAt,
  }
}

function effectiveStage(stage: unknown): DealStage {
  return typeof stage === 'string' &&
    DEAL_STAGES.includes(stage as DealStage)
    ? (stage as DealStage)
    : 'NEW'
}

function effectiveStageBeforeClosure(stage: unknown): DealStage | null {
  return typeof stage === 'string' &&
    DEAL_STAGES.includes(stage as DealStage)
    ? (stage as DealStage)
    : null
}

function isReopenStage(stage: unknown): stage is DealStage {
  return (
    typeof stage === 'string' &&
    DEAL_STAGES.some((candidate) => candidate === stage) &&
    stage !== 'WON' &&
    stage !== 'LOST'
  )
}

function toSafeDeal(deal: DealResponseFields): SafeDeal {
  return {
    id: deal._id.toString(),
    title: deal.title,
    value: deal.value.toString(),
    expectedCloseDate: deal.expectedCloseDate,
    ownerSalesRepId: deal.ownerSalesRep.toString(),
    companyId: deal.company.toString(),
    stage: effectiveStage(deal.stage),
    stageBeforeClosure: effectiveStageBeforeClosure(deal.stageBeforeClosure),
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
  session?: ClientSession,
): Promise<DealDocument> {
  validateDealId(dealId)
  const dealQuery = Deal.findById(dealId)
  if (session) {
    dealQuery.session(session)
  }
  const deal = await dealQuery

  if (!deal) {
    throw new HttpError('Deal not found.', 404)
  }

  if (auth.role === 'MANAGER' || deal.ownerSalesRep.toString() === auth.userId) {
    return deal
  }

  const collaboratorQuery = DealCollaborator.findOne({
    deal: deal._id,
    salesRep: auth.userId,
  }).select('permission')
  if (session) {
    collaboratorQuery.session(session)
  }
  const collaborator = await collaboratorQuery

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

async function updateDealInTransaction(
  dealId: string,
  input: UpdateDealInput,
  auth: DealAuth,
  session: ClientSession,
): Promise<{ deal: DealDocument; ownerChanged: boolean }> {
  const currentDeal = await Deal.findById(dealId).session(session)
  if (!currentDeal) {
    throw new HttpError('Deal not found.', 404)
  }

  const previousOwner = currentDeal.ownerSalesRep
  const company = input.companyId
    ? await findAvailableCompany(input.companyId, auth, session)
    : undefined
  const newOwnerSalesRepId = input.ownerSalesRepId
  const newOwner = newOwnerSalesRepId
    ? await findSalesRep(newOwnerSalesRepId, session)
    : undefined
  const ownerChanged = newOwner !== undefined &&
    previousOwner.toString() !== newOwner.toString()
  const expectedCloseDateChanged =
    input.expectedCloseDate !== undefined &&
    currentDeal.expectedCloseDate.getTime() !== input.expectedCloseDate.getTime()
  const { companyId, ownerSalesRepId, value, ...dealFields } = input
  const hasOtherUpdates =
    Object.keys(dealFields).length > 0 || company !== undefined || value !== undefined
  if (newOwner !== undefined && !ownerChanged && !hasOtherUpdates) {
    return { deal: currentDeal, ownerChanged: false }
  }

  Object.assign(currentDeal, dealFields)
  if (value !== undefined) {
    currentDeal.value = decimal128(value)
  }
  if (company !== undefined) {
    currentDeal.company = company
  }
  if (newOwner !== undefined && ownerChanged) {
    currentDeal.ownerSalesRep = newOwner
    await DealCollaborator.deleteOne({
      deal: currentDeal._id,
      salesRep: newOwner,
    }).session(session)
  }
  if (ownerChanged || expectedCloseDateChanged) {
    currentDeal.pastDueDismissedBy = null
    currentDeal.pastDueDismissedForExpectedCloseDate = null
    currentDeal.pastDueContextVersion = (currentDeal.pastDueContextVersion ?? 0) + 1
  }
  await currentDeal.save({ session })

  if (ownerChanged && newOwner !== undefined) {
    await DealActivity.create(
      [
        {
          deal: currentDeal._id,
          actor: auth.userId,
          type: 'OWNER_REASSIGNED',
          fromStage: null,
          toStage: null,
          reason: null,
          note: null,
          previousOwner,
          newOwner,
        },
      ],
      { session },
    )
  }
  return { deal: currentDeal, ownerChanged }
}

function bulkFailure(dealId: string, error: unknown): BulkDealRejection {
  if (error instanceof HttpError) {
    return {
      dealId,
      status: 'rejected',
      error: { statusCode: error.statusCode, message: error.message },
    }
  }

  console.error(
    'Bulk Deal operation failed:',
    error instanceof Error ? error.name : 'Unknown error',
  )
  return {
    dealId,
    status: 'rejected',
    error: { statusCode: 500, message: 'Internal server error.' },
  }
}

async function processDealBatch(
  dealIds: string[],
  operation: (dealId: string) => Promise<{ deal: DealDocument; changed: boolean }>,
): Promise<BulkDealResult> {
  const results: BulkDealItemResult[] = []
  for (const dealId of dealIds) {
    try {
      const { deal, changed } = await operation(dealId)
      results.push({
        dealId,
        status: 'succeeded',
        changed,
        deal: toSafeDeal(deal),
      })
    } catch (error) {
      results.push(bulkFailure(dealId, error))
    }
  }

  const successCount = results.filter((result) => result.status === 'succeeded').length
  return {
    results,
    summary: {
      successCount,
      rejectionCount: results.length - successCount,
    },
  }
}

function decimal128(value: string): Types.Decimal128 {
  return Types.Decimal128.fromString(value)
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export async function listDeals(
  input: ListDealsQuery,
  auth: DealAuth,
): Promise<{
  deals: SafeDealListItem[]
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
}> {
  const pipeline: PipelineStage[] = []
  addDealVisibilityStages(pipeline, auth)

  const filters: Record<string, unknown> = {}
  if (input.companyId) {
    filters.company = new Types.ObjectId(input.companyId)
  }
  if (input.stage) {
    if (input.stage === 'NEW') {
      filters.$or = [{ stage: 'NEW' }, { stage: { $exists: false } }]
    } else {
      filters.stage = input.stage
    }
  }
  if (input.ownerSalesRepId) {
    filters.ownerSalesRep = new Types.ObjectId(input.ownerSalesRepId)
  }
  if (Object.keys(filters).length > 0) {
    pipeline.push({ $match: filters })
  }

  pipeline.push({
    $lookup: {
      from: Company.collection.name,
      localField: 'company',
      foreignField: '_id',
      pipeline: [{ $project: { _id: 0, name: 1 } }],
      as: 'companyInfo',
    },
  })
  pipeline.push({
    $unwind: { path: '$companyInfo', preserveNullAndEmptyArrays: true },
  })

  if (input.search) {
    const search = new RegExp(escapeRegex(input.search), 'i')
    pipeline.push({
      $match: {
        $or: [{ title: search }, { 'companyInfo.name': search }],
      },
    })
  }

  const direction = input.sortOrder === 'asc' ? 1 : -1
  const sort: Record<string, 1 | -1> = {
    [input.sortBy]: direction,
    _id: 1,
  }
  const offset = (input.page - 1) * input.pageSize
  pipeline.push({ $sort: sort })
  pipeline.push({
    $facet: {
      deals: [
        { $skip: offset },
        { $limit: input.pageSize },
        {
          $project: {
            _id: 1,
            title: 1,
            value: 1,
            expectedCloseDate: 1,
            ownerSalesRep: 1,
            company: 1,
            companyName: { $ifNull: ['$companyInfo.name', null] },
            stage: 1,
            stageBeforeClosure: 1,
            createdAt: 1,
            updatedAt: 1,
          },
        },
      ],
      total: [{ $count: 'count' }],
    },
  })

  const [result] = await Deal.aggregate<DealDiscoveryFacet>(pipeline).allowDiskUse(true)
  const total = result?.total[0]?.count ?? 0
  return {
    deals: (result?.deals ?? []).map((deal) => ({
      ...toSafeDeal(deal),
      companyName: deal.companyName,
    })),
    pagination: {
      page: input.page,
      pageSize: input.pageSize,
      total,
      totalPages: Math.ceil(total / input.pageSize),
    },
  }
}

function csvCell(value: string, userControlledText = false): string {
  const formulaSafeValue =
    userControlledText && /^[\uFEFF\s]*[=+\-@]/u.test(value) ? `'${value}` : value
  return `"${formulaSafeValue.replace(/"/g, '""')}"`
}

function toDealCsvRow(deal: DealExportRow): string {
  return [
    csvCell(deal._id.toString()),
    csvCell(deal.title, true),
    csvCell(deal.companyName ?? '', true),
    csvCell(deal.ownerSalesRep.toString()),
    csvCell(effectiveStage(deal.stage)),
    csvCell(deal.value.toString()),
    csvCell(calculateWeightedDealValue(deal.value.toString(), deal.stage)),
    csvCell(deal.expectedCloseDate.toISOString()),
  ].join(',')
}

export async function* exportDealsCsv(auth: DealAuth): AsyncGenerator<string> {
  const pipeline: PipelineStage[] = []
  addDealVisibilityStages(pipeline, auth)
  pipeline.push(
    { $match: { stage: { $nin: ['WON', 'LOST'] } } },
    {
      $lookup: {
        from: Company.collection.name,
        localField: 'company',
        foreignField: '_id',
        pipeline: [{ $project: { _id: 0, name: 1 } }],
        as: 'companyInfo',
      },
    },
    { $unwind: { path: '$companyInfo', preserveNullAndEmptyArrays: true } },
    { $sort: { _id: 1 } },
    {
      $project: {
        _id: 1,
        title: 1,
        value: 1,
        expectedCloseDate: 1,
        ownerSalesRep: 1,
        companyName: { $ifNull: ['$companyInfo.name', null] },
        stage: 1,
      },
    },
  )

  const cursor = Deal.aggregate<DealExportRow>(pipeline)
    .allowDiskUse(true)
    .cursor({ batchSize: 100 })
  try {
    yield 'dealId,title,companyName,ownerSalesRepId,stage,value,stageWeightedValue,expectedCloseDate\r\n'
    for await (const deal of cursor) {
      yield `${toDealCsvRow(deal)}\r\n`
    }
  } finally {
    await cursor.close()
  }
}

export async function getDeal(dealId: string, auth: DealAuth): Promise<SafeDeal> {
  return toSafeDeal(await findAccessibleDeal(dealId, auth))
}

export async function addDealNote(
  dealId: string,
  input: AddDealNoteInput,
  auth: DealAuth,
): Promise<SafeDealActivity> {
  const deal = await findAccessibleDeal(dealId, auth, 'EDIT')
  const actor = await User.findById(auth.userId).select('name')
  if (!actor) {
    throw new HttpError('Authentication required.', 401)
  }

  const [activity] = await DealActivity.create([
    {
      deal: deal._id,
      actor: auth.userId,
      type: 'NOTE_ADDED',
      fromStage: null,
      toStage: null,
      reason: null,
      note: input.note,
      previousOwner: null,
      newOwner: null,
    },
  ])
  return toSafeDealActivity(activity, actor.name)
}

export async function listDealActivity(
  dealId: string,
  auth: DealAuth,
): Promise<SafeDealActivity[]> {
  const deal = await findAccessibleDeal(dealId, auth)
  const activities = await DealActivity.find({ deal: deal._id }).sort({ createdAt: 1, _id: 1 })
  const actorIds = [...new Set(activities.map((activity) => activity.actor.toString()))]
  const actors = await User.find({ _id: { $in: actorIds } }).select('name')
  const actorNames = new Map(actors.map((actor) => [actor._id.toString(), actor.name]))

  return activities.map((activity) =>
    toSafeDealActivity(activity, actorNames.get(activity.actor.toString()) ?? null),
  )
}

export async function listDealActivityFeed(
  input: ListDealActivityQuery,
  auth: DealAuth,
): Promise<{
  activities: SafeDealActivityListItem[]
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
}> {
  const pipeline: PipelineStage[] = []
  addDealVisibilityStages(pipeline, auth)

  const dealFilters: Record<string, unknown> = {}
  if (input.dealId) {
    dealFilters._id = new Types.ObjectId(input.dealId)
  }
  if (Object.keys(dealFilters).length > 0) {
    pipeline.push({ $match: dealFilters })
  }

  pipeline.push({
    $lookup: {
      from: Company.collection.name,
      localField: 'company',
      foreignField: '_id',
      pipeline: [{ $project: { _id: 0, name: 1 } }],
      as: 'companyInfo',
    },
  })
  pipeline.push({
    $unwind: { path: '$companyInfo', preserveNullAndEmptyArrays: true },
  })

  if (input.search) {
    pipeline.push({
      $match: { title: new RegExp(escapeRegex(input.search), 'i') },
    })
  }

  pipeline.push({
    $lookup: {
      from: DealActivity.collection.name,
      localField: '_id',
      foreignField: 'deal',
      as: 'activity',
    },
  })
  pipeline.push({ $unwind: '$activity' })
  if (input.type) {
    pipeline.push({ $match: { 'activity.type': input.type } })
  }
  pipeline.push({ $sort: { 'activity.createdAt': 1, 'activity._id': 1 } })

  const offset = (input.page - 1) * input.pageSize
  pipeline.push({
    $facet: {
      activities: [
        { $skip: offset },
        { $limit: input.pageSize },
        {
          $lookup: {
            from: User.collection.name,
            localField: 'activity.actor',
            foreignField: '_id',
            pipeline: [{ $project: { _id: 0, name: 1 } }],
            as: 'actorInfo',
          },
        },
        { $unwind: { path: '$actorInfo', preserveNullAndEmptyArrays: true } },
        {
          $project: {
            _id: 0,
            activityId: '$activity._id',
            dealId: '$_id',
            dealTitle: '$title',
            ownerSalesRepId: '$ownerSalesRep',
            companyName: { $ifNull: ['$companyInfo.name', null] },
            actorId: '$activity.actor',
            actorName: { $ifNull: ['$actorInfo.name', null] },
            type: '$activity.type',
            fromStage: { $ifNull: ['$activity.fromStage', null] },
            toStage: { $ifNull: ['$activity.toStage', null] },
            reason: { $ifNull: ['$activity.reason', null] },
            note: { $ifNull: ['$activity.note', null] },
            previousOwnerId: { $ifNull: ['$activity.previousOwner', null] },
            newOwnerId: { $ifNull: ['$activity.newOwner', null] },
            createdAt: '$activity.createdAt',
          },
        },
      ],
      total: [{ $count: 'count' }],
    },
  })

  const [facet] = await Deal.aggregate<DealActivityListFacet>(pipeline)
  const total = facet?.total[0]?.count ?? 0
  const activities = (facet?.activities ?? []).map((activity) => ({
    id: activity.activityId.toString(),
    dealId: activity.dealId.toString(),
    actor: { id: activity.actorId.toString(), name: activity.actorName },
    type: activity.type,
    fromStage: activity.fromStage,
    toStage: activity.toStage,
    reason: activity.reason,
    note: activity.note,
    previousOwnerId: activity.previousOwnerId?.toString() ?? null,
    newOwnerId: activity.newOwnerId?.toString() ?? null,
    createdAt: activity.createdAt,
    dealTitle: activity.dealTitle,
    ownerSalesRepId: activity.ownerSalesRepId.toString(),
    companyName: activity.companyName,
  }))

  return {
    activities,
    pagination: {
      page: input.page,
      pageSize: input.pageSize,
      total,
      totalPages: Math.ceil(total / input.pageSize),
    },
  }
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

  const session = await mongoose.startSession()
  let createdDeal: DealDocument | undefined
  try {
    await session.withTransaction(async () => {
      const ownerSalesRep = await findSalesRep(ownerSalesRepId, session)
      const company = await findAvailableCompany(input.companyId, auth, session)
      const [deal] = await Deal.create(
        [
          {
            title: input.title,
            value: decimal128(input.value),
            expectedCloseDate: input.expectedCloseDate,
            ownerSalesRep,
            company,
          },
        ],
        { session },
      )

      await DealActivity.create(
        [
          {
            deal: deal._id,
            actor: auth.userId,
            type: 'DEAL_CREATED',
            fromStage: null,
            toStage: 'NEW',
            reason: null,
            note: null,
            previousOwner: null,
            newOwner: deal.ownerSalesRep,
          },
        ],
        { session },
      )
      createdDeal = deal
    })
  } finally {
    await session.endSession()
  }

  if (!createdDeal) {
    throw new Error('Deal creation transaction did not complete.')
  }
  return toSafeDeal(createdDeal)
}

export async function updateDeal(
  dealId: string,
  input: UpdateDealInput,
  auth: DealAuth,
): Promise<SafeDeal> {
  if (auth.role === 'MANAGER' && input.ownerSalesRepId) {
    validateDealId(dealId)
    const session = await mongoose.startSession()
    let updatedDeal: DealDocument | undefined
    try {
      await session.withTransaction(async () => {
        updatedDeal = undefined
        const result = await updateDealInTransaction(dealId, input, auth, session)
        updatedDeal = result.deal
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
  const ownerChanged =
    ownerSalesRep !== undefined &&
    deal.ownerSalesRep.toString() !== ownerSalesRep.toString()
  const expectedCloseDateChanged =
    input.expectedCloseDate !== undefined &&
    deal.expectedCloseDate.getTime() !== input.expectedCloseDate.getTime()
  const { companyId, ownerSalesRepId, value, ...dealFields } = input

  if (ownerChanged || expectedCloseDateChanged) {
    const updateFields = {
      ...dealFields,
      pastDueDismissedBy: null,
      pastDueDismissedForExpectedCloseDate: null,
      ...(value !== undefined ? { value: decimal128(value) } : {}),
      ...(company !== undefined ? { company } : {}),
      ...(ownerSalesRep !== undefined ? { ownerSalesRep } : {}),
    }

    const contextVersion = deal.pastDueContextVersion ?? 0
    const updatedDeal = await Deal.findOneAndUpdate(
      {
        _id: deal._id,
        ownerSalesRep: deal.ownerSalesRep,
        expectedCloseDate: deal.expectedCloseDate,
        $expr: {
          $eq: [
            { $ifNull: ['$pastDueContextVersion', 0] },
            contextVersion,
          ],
        },
      },
      {
        $set: updateFields,
        $inc: { pastDueContextVersion: 1 },
      },
      { new: true, runValidators: true },
    )
    if (!updatedDeal) {
      throw new HttpError('Deal changed before its context could be updated.', 409)
    }
    return toSafeDeal(updatedDeal)
  }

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

export async function bulkReassignDeals(
  input: BulkReassignDealsInput,
  auth: DealAuth,
): Promise<BulkDealResult> {
  if (auth.role !== 'MANAGER') {
    throw new HttpError('Only managers can transfer deal ownership.', 403)
  }
  if (new Set(input.dealIds.map((dealId) => dealId.toLowerCase())).size !== input.dealIds.length) {
    throw new HttpError('Deal IDs must be unique.', 400)
  }

  await findSalesRep(input.ownerSalesRepId)
  return processDealBatch(input.dealIds, async (dealId) => {
    validateDealId(dealId)
    const session = await mongoose.startSession()
    let updatedDeal: DealDocument | undefined
    let ownerChanged = false
    try {
      await session.withTransaction(async () => {
        updatedDeal = undefined
        ownerChanged = false
        const result = await updateDealInTransaction(
          dealId,
          { ownerSalesRepId: input.ownerSalesRepId },
          auth,
          session,
        )
        updatedDeal = result.deal
        ownerChanged = result.ownerChanged
      })
    } finally {
      await session.endSession()
    }

    if (!updatedDeal) {
      throw new Error('Deal ownership transaction did not complete.')
    }
    return {
      deal: updatedDeal,
      changed: ownerChanged,
    }
  })
}

const stageTransitionErrorMessages: Record<DealStageTransitionError, string> = {
  INVALID_STAGE: 'Invalid Deal stage.',
  SAME_STAGE: 'Deal is already in the requested stage.',
  CLOSED_STAGE: 'WON and LOST Deals cannot change stages.',
  NOT_ALLOWED: 'Deal stage transition is not allowed.',
  REASON_REQUIRED: 'A non-empty reason is required to move a Deal backward.',
}

async function transitionDealStageInTransaction(
  dealId: string,
  input: TransitionDealStageInput,
  auth: DealAuth,
  session: ClientSession,
  forwardOnly = false,
): Promise<DealDocument> {
  const deal = await findAccessibleDeal(dealId, auth, 'EDIT', session)
  const previousStage = deal.stage
  const transition = validateDealStageTransition(
    previousStage,
    input.stage,
    forwardOnly ? 'Bulk Deal stage operations only advance stages.' : input.reason,
  )

  if (!transition.valid) {
    throw new HttpError(stageTransitionErrorMessages[transition.error], 400)
  }
  if (forwardOnly && transition.direction !== 'FORWARD') {
    throw new HttpError('Bulk Deal stage operations only allow forward transitions.', 400)
  }

  const currentStageFilter =
    previousStage === 'NEW'
      ? { $or: [{ stage: 'NEW' }, { stage: { $exists: false } }] }
      : { stage: previousStage }
  const stageUpdate: { stage: DealStage; stageBeforeClosure?: DealStage } = {
    stage: input.stage,
  }
  if (input.stage === 'WON' || input.stage === 'LOST') {
    stageUpdate.stageBeforeClosure = previousStage
  }
  const transitionedDeal = await Deal.findOneAndUpdate(
    { _id: deal._id, ...currentStageFilter },
    { $set: stageUpdate },
    { new: true, runValidators: true, session },
  )

  if (!transitionedDeal) {
    throw new HttpError('Deal stage changed before the transition could be applied.', 409)
  }

  await DealActivity.create(
    [
      {
        deal: transitionedDeal._id,
        actor: auth.userId,
        type: transition.direction === 'FORWARD' ? 'STAGE_CHANGED' : 'STAGE_MOVED_BACK',
        fromStage: previousStage,
        toStage: input.stage,
        reason: transition.direction === 'BACKWARD' ? input.reason ?? null : null,
        note: null,
        previousOwner: null,
        newOwner: null,
      },
    ],
    { session },
  )
  return transitionedDeal
}

export async function transitionDealStage(
  dealId: string,
  input: TransitionDealStageInput,
  auth: DealAuth,
): Promise<SafeDeal> {
  const session = await mongoose.startSession()
  let updatedDeal: DealDocument | undefined
  try {
    await session.withTransaction(async () => {
      updatedDeal = undefined
      updatedDeal = await transitionDealStageInTransaction(dealId, input, auth, session)
    })
  } finally {
    await session.endSession()
  }

  if (!updatedDeal) {
    throw new Error('Deal stage transition transaction did not complete.')
  }
  return toSafeDeal(updatedDeal)
}

export async function bulkAdvanceDeals(
  input: BulkAdvanceDealsInput,
  auth: DealAuth,
): Promise<BulkDealResult> {
  if (new Set(input.dealIds.map((dealId) => dealId.toLowerCase())).size !== input.dealIds.length) {
    throw new HttpError('Deal IDs must be unique.', 400)
  }

  return processDealBatch(input.dealIds, async (dealId) => {
    validateDealId(dealId)
    const session = await mongoose.startSession()
    let updatedDeal: DealDocument | undefined
    try {
      await session.withTransaction(async () => {
        updatedDeal = undefined
        updatedDeal = await transitionDealStageInTransaction(
          dealId,
          { stage: input.stage },
          auth,
          session,
          true,
        )
      })
    } finally {
      await session.endSession()
    }

    if (!updatedDeal) {
      throw new Error('Deal stage transaction did not complete.')
    }
    return { deal: updatedDeal, changed: true }
  })
}

export async function reopenDeal(dealId: string, auth: DealAuth): Promise<SafeDeal> {
  if (auth.role !== 'MANAGER') {
    throw new HttpError('Only Managers can reopen Deals.', 403)
  }

  const session = await mongoose.startSession()
  let reopenedDeal: DealDocument | undefined
  let validatedState: { stage: 'WON' | 'LOST'; restoreStage: DealStage } | undefined
  try {
    await session.withTransaction(async () => {
      const deal = await findAccessibleDeal(dealId, auth, 'EDIT', session)

      if (
        validatedState &&
        (deal.stage !== validatedState.stage ||
          deal.stageBeforeClosure !== validatedState.restoreStage)
      ) {
        throw new HttpError('Deal changed before it could be reopened.', 409)
      }

      if (deal.stage !== 'WON' && deal.stage !== 'LOST') {
        throw new HttpError('Only WON or LOST Deals can be reopened.', 400)
      }

      const previousStage = deal.stage
      const restoreStage = deal.stageBeforeClosure
      if (!isReopenStage(restoreStage)) {
        throw new HttpError(
          'Deal cannot be reopened because its previous stage is missing or invalid.',
          400,
        )
      }
      validatedState = { stage: previousStage, restoreStage }

      const updated = await Deal.findOneAndUpdate(
        {
          _id: deal._id,
          stage: previousStage,
          stageBeforeClosure: restoreStage,
        },
        { $set: { stage: restoreStage, stageBeforeClosure: null } },
        { new: true, runValidators: true, session },
      )

      if (!updated) {
        throw new HttpError('Deal changed before it could be reopened.', 409)
      }

      await DealActivity.create(
        [
          {
            deal: updated._id,
            actor: auth.userId,
            type: 'DEAL_REOPENED',
            fromStage: previousStage,
            toStage: restoreStage,
            reason: null,
            note: null,
            previousOwner: null,
            newOwner: null,
          },
        ],
        { session },
      )
      reopenedDeal = updated
    })
  } finally {
    await session.endSession()
  }

  if (!reopenedDeal) {
    throw new Error('Deal reopening transaction did not complete.')
  }
  return toSafeDeal(reopenedDeal)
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

export async function listDealCollaboratorOptions(
  dealId: string,
  auth: DealAuth,
): Promise<SalesRepOption[]> {
  const deal = await findManageableDeal(dealId, auth)
  const ownerSalesRepId = deal.ownerSalesRep.toString()
  const [collaboratorIds, users] = await Promise.all([
    DealCollaborator.distinct('salesRep', { deal: deal._id }),
    listSalesRepOptions(),
  ])
  const excludedIds = new Set([
    ownerSalesRepId.toLowerCase(),
    ...collaboratorIds.map((id) => id.toString().toLowerCase()),
  ])
  return users.filter((user) => !excludedIds.has(user.id.toLowerCase()))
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
