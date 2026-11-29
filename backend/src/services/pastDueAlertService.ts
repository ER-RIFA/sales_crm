import mongoose, { Types, type PipelineStage } from 'mongoose'
import { HttpError } from '../errors/HttpError.ts'
import { Deal } from '../models/Deal.ts'
import type { DealStage } from '../types/dealLifecycle.ts'
import type { UserRole } from '../models/User.ts'
import { addDealVisibilityStages } from './dealVisibility.ts'

const OPEN_STAGES = ['NEW', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION'] as const

export interface AlertAuth {
  userId: string
  role: UserRole
}

interface PastDueDealRow {
  _id: Types.ObjectId
  title: string
  expectedCloseDate: Date
  stage: DealStage
  ownerSalesRep: Types.ObjectId
}

interface DismissibleDealRow {
  _id: Types.ObjectId
  ownerSalesRep: Types.ObjectId
  expectedCloseDate: Date
  stage?: DealStage
  pastDueContextVersion: number
  pastDueDismissedBy?: Types.ObjectId | null
  pastDueDismissedForExpectedCloseDate?: Date | null
}

export interface PastDueDismissalContext {
  dealId: Types.ObjectId
  ownerSalesRep: Types.ObjectId
  expectedCloseDate: Date
  contextVersion: number
}

export interface PastDueAlert {
  dealId: string
  title: string
  expectedCloseDate: string
  stage: DealStage
  ownerSalesRepId: string
}

export interface PastDueAlertResponse {
  generatedAt: string
  count: number
  alerts: PastDueAlert[]
}

function getUtcStartOfDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
}

function effectiveOpenStage(stage: unknown): DealStage {
  if (typeof stage !== 'string') {
    return 'NEW'
  }
  return OPEN_STAGES.find((openStage) => openStage === stage) ?? 'NEW'
}

function isDismissedForCurrentContext(deal: DismissibleDealRow): boolean {
  return (
    deal.pastDueDismissedBy?.toString() === deal.ownerSalesRep.toString() &&
    deal.pastDueDismissedForExpectedCloseDate?.getTime() ===
      deal.expectedCloseDate.getTime()
  )
}

export async function listPastDueAlerts(
  auth: AlertAuth,
  now: Date = new Date(),
): Promise<PastDueAlertResponse> {
  const currentTime = new Date(now.getTime())
  const startOfTodayUtc = getUtcStartOfDay(currentTime)
  const pipeline: PipelineStage[] = []
  addDealVisibilityStages(pipeline, auth)
  pipeline.push(
    {
      $match: {
        stage: { $nin: ['WON', 'LOST'] },
        expectedCloseDate: { $lt: startOfTodayUtc },
        $expr: {
          $not: [
            {
              $and: [
                { $eq: ['$pastDueDismissedBy', '$ownerSalesRep'] },
                {
                  $eq: [
                    '$pastDueDismissedForExpectedCloseDate',
                    '$expectedCloseDate',
                  ],
                },
              ],
            },
          ],
        },
      },
    },
    {
      $project: {
        _id: 1,
        title: 1,
        expectedCloseDate: 1,
        ownerSalesRep: 1,
        stage: {
          $let: {
            vars: { effectiveStage: { $ifNull: ['$stage', 'NEW'] } },
            in: {
              $cond: [
                { $in: ['$$effectiveStage', OPEN_STAGES] },
                '$$effectiveStage',
                'NEW',
              ],
            },
          },
        },
      },
    },
    { $sort: { expectedCloseDate: 1, _id: 1 } },
  )

  const rows = await Deal.aggregate<PastDueDealRow>(pipeline)
  const alerts = rows.map((deal) => ({
    dealId: deal._id.toString(),
    title: deal.title,
    expectedCloseDate: deal.expectedCloseDate.toISOString(),
    stage: effectiveOpenStage(deal.stage),
    ownerSalesRepId: deal.ownerSalesRep.toString(),
  }))

  return {
    generatedAt: currentTime.toISOString(),
    count: alerts.length,
    alerts,
  }
}

export async function compareAndSetPastDueDismissal(
  context: PastDueDismissalContext,
  startOfTodayUtc: Date,
): Promise<void> {
  const updatedDeal = await Deal.findOneAndUpdate(
    {
      _id: context.dealId,
      ownerSalesRep: context.ownerSalesRep,
      expectedCloseDate: {
        $eq: context.expectedCloseDate,
        $lt: startOfTodayUtc,
      },
      stage: { $nin: ['WON', 'LOST'] },
      $expr: {
        $eq: [
          { $ifNull: ['$pastDueContextVersion', 0] },
          context.contextVersion,
        ],
      },
    },
    {
      $set: {
        pastDueDismissedBy: context.ownerSalesRep,
        pastDueDismissedForExpectedCloseDate: context.expectedCloseDate,
        pastDueContextVersion: context.contextVersion,
      },
    },
    { runValidators: true, timestamps: false },
  )

  if (!updatedDeal) {
    throw new HttpError('Deal changed before its alert could be dismissed.', 409)
  }
}

export async function dismissPastDueAlert(
  dealId: string,
  auth: AlertAuth,
  now: Date = new Date(),
): Promise<void> {
  if (!mongoose.isObjectIdOrHexString(dealId)) {
    throw new HttpError('Invalid Deal ID.', 400)
  }

  const currentTime = new Date(now.getTime())
  const startOfTodayUtc = getUtcStartOfDay(currentTime)
  const objectId = new Types.ObjectId(dealId)
  const visibilityPipeline: PipelineStage[] = []
  addDealVisibilityStages(visibilityPipeline, auth)
  visibilityPipeline.push(
    { $match: { _id: objectId } },
    {
      $project: {
        _id: 1,
        ownerSalesRep: 1,
        expectedCloseDate: 1,
        stage: 1,
        pastDueContextVersion: { $ifNull: ['$pastDueContextVersion', 0] },
        pastDueDismissedBy: 1,
        pastDueDismissedForExpectedCloseDate: 1,
      },
    },
  )

  const [deal] = await Deal.aggregate<DismissibleDealRow>(visibilityPipeline)
  if (!deal) {
    throw new HttpError('Deal not found.', 404)
  }
  if (deal.ownerSalesRep.toString() !== auth.userId) {
    throw new HttpError('Only the current Deal owner can dismiss this alert.', 403)
  }
  if (
    deal.stage === 'WON' ||
    deal.stage === 'LOST' ||
    deal.expectedCloseDate >= startOfTodayUtc
  ) {
    throw new HttpError('Deal is not currently eligible for dismissal.', 409)
  }
  if (isDismissedForCurrentContext(deal)) {
    return
  }

  await compareAndSetPastDueDismissal(
    {
      dealId: objectId,
      ownerSalesRep: deal.ownerSalesRep,
      expectedCloseDate: deal.expectedCloseDate,
      contextVersion: deal.pastDueContextVersion,
    },
    startOfTodayUtc,
  )
}
