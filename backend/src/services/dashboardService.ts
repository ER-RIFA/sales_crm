import { Types, type PipelineStage } from 'mongoose'
import { Deal } from '../models/Deal.ts'
import { DealActivity } from '../models/DealActivity.ts'
import { User } from '../models/User.ts'
import type { UserRole } from '../models/User.ts'
import { addDealVisibilityStages } from './dealVisibility.ts'
import { getPipelineValueSummary } from './weightedPipeline.ts'

const OPEN_STAGES = ['NEW', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION'] as const
const WEEK_MILLISECONDS = 7 * 24 * 60 * 60 * 1000
const WEEKS_TO_REPORT = 8

type DashboardAuth = { userId: string; role: UserRole }
type DealStage = (typeof OPEN_STAGES)[number]
type DealOutcome = 'WON' | 'LOST'

interface OwnerBreakdownRow {
  ownerSalesRepId: Types.ObjectId | null
  ownerName: string | null
  count: number
}

interface StageBreakdownRow {
  _id: DealStage
  count: number
}

interface HistoryCountRow {
  _id: {
    period: 'month' | 'week'
    outcome: DealOutcome | null
    weekIndex: number | null
  }
  count: number
}

interface DashboardAggregationResult {
  openCount: Array<{ count: number }>
  byStage: StageBreakdownRow[]
  byOwner: OwnerBreakdownRow[]
  history: HistoryCountRow[]
}

export interface DashboardResponse {
  generatedAt: string
  timezone: 'UTC'
  openDeals: {
    count: number
    byStage: Array<{ stage: DealStage; count: number }>
    byOwner: Array<{
      ownerSalesRepId: string | null
      ownerName: string | null
      count: number
    }>
  }
  totalPipelineValue: { value: string }
  weightedPipelineValue: { value: string }
  dealsWonThisMonth: number
  dealsLostThisMonth: number
  dealsWonPerWeek: Array<{ weekStart: string; count: number }>
}

function getUtcWeekStart(date: Date): Date {
  const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  const daysSinceMonday = (date.getUTCDay() + 6) % 7
  return new Date(midnight - daysSinceMonday * 24 * 60 * 60 * 1000)
}

export async function getDashboard(
  auth: DashboardAuth,
  now: Date = new Date(),
): Promise<DashboardResponse> {
  const currentTime = new Date(now.getTime())
  const monthStart = new Date(Date.UTC(currentTime.getUTCFullYear(), currentTime.getUTCMonth(), 1))
  const nextMonthStart = new Date(
    Date.UTC(currentTime.getUTCFullYear(), currentTime.getUTCMonth() + 1, 1),
  )
  const currentWeekStart = getUtcWeekStart(currentTime)
  const chartStart = new Date(
    currentWeekStart.getTime() - (WEEKS_TO_REPORT - 1) * WEEK_MILLISECONDS,
  )

  const pipeline: PipelineStage[] = []
  addDealVisibilityStages(pipeline, auth)
  pipeline.push({
    $facet: {
      openCount: [
        { $match: { stage: { $nin: ['WON', 'LOST'] } } },
        { $count: 'count' },
      ],
      byStage: [
        { $match: { stage: { $nin: ['WON', 'LOST'] } } },
        {
          $set: {
            dashboardStage: {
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
        { $group: { _id: '$dashboardStage', count: { $sum: 1 } } },
      ],
      byOwner: [
        { $match: { stage: { $nin: ['WON', 'LOST'] } } },
        { $group: { _id: '$ownerSalesRep', count: { $sum: 1 } } },
        {
          $lookup: {
            from: User.collection.name,
            let: { ownerId: '$_id' },
            pipeline: [
              { $match: { $expr: { $eq: ['$_id', '$$ownerId'] } } },
              { $project: { _id: 0, name: 1 } },
            ],
            as: 'ownerInfo',
          },
        },
        {
          $project: {
            _id: 0,
            ownerSalesRepId: '$_id',
            ownerName: {
              $ifNull: [{ $arrayElemAt: ['$ownerInfo.name', 0] }, null],
            },
            count: 1,
          },
        },
        { $sort: { ownerName: 1, ownerSalesRepId: 1 } },
      ],
      history: [
        {
          $lookup: {
            from: DealActivity.collection.name,
            let: { dashboardDealId: '$_id' },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $and: [
                      { $eq: ['$deal', '$$dashboardDealId'] },
                      { $eq: ['$type', 'STAGE_CHANGED'] },
                      { $in: ['$toStage', ['WON', 'LOST']] },
                      { $gte: ['$createdAt', chartStart] },
                      { $lt: ['$createdAt', nextMonthStart] },
                    ],
                  },
                },
              },
              {
                $set: {
                  monthOutcome: {
                    $cond: [
                      {
                        $and: [
                          { $gte: ['$createdAt', monthStart] },
                          { $lt: ['$createdAt', nextMonthStart] },
                        ],
                      },
                      '$toStage',
                      null,
                    ],
                  },
                  weekIndex: {
                    $cond: [
                      {
                        $and: [
                          { $eq: ['$toStage', 'WON'] },
                          { $lt: ['$createdAt', currentTime] },
                        ],
                      },
                      {
                        $floor: {
                          $divide: [
                            { $subtract: ['$createdAt', chartStart] },
                            WEEK_MILLISECONDS,
                          ],
                        },
                      },
                      null,
                    ],
                  },
                },
              },
              {
                $project: {
                  _id: 0,
                  periodRecords: {
                    $concatArrays: [
                      {
                        $cond: [
                          { $ne: ['$monthOutcome', null] },
                          [{ period: 'month', key: '$monthOutcome' }],
                          [],
                        ],
                      },
                      {
                        $cond: [
                          { $ne: ['$weekIndex', null] },
                          [{ period: 'week', key: '$weekIndex' }],
                          [],
                        ],
                      },
                    ],
                  },
                },
              },
              { $unwind: '$periodRecords' },
              {
                $group: {
                  _id: {
                    deal: '$$dashboardDealId',
                    period: '$periodRecords.period',
                    key: '$periodRecords.key',
                  },
                },
              },
              {
                $project: {
                  _id: 0,
                  deal: '$_id.deal',
                  period: '$_id.period',
                  outcome: {
                    $cond: [{ $eq: ['$_id.period', 'month'] }, '$_id.key', null],
                  },
                  weekIndex: {
                    $cond: [{ $eq: ['$_id.period', 'week'] }, '$_id.key', null],
                  },
                },
              },
            ],
            as: 'closurePeriods',
          },
        },
        { $unwind: '$closurePeriods' },
        { $replaceRoot: { newRoot: '$closurePeriods' } },
        {
          $group: {
            _id: {
              deal: '$deal',
              period: '$period',
              outcome: '$outcome',
              weekIndex: '$weekIndex',
            },
          },
        },
        {
          $group: {
            _id: {
              period: '$_id.period',
              outcome: '$_id.outcome',
              weekIndex: '$_id.weekIndex',
            },
            count: { $sum: 1 },
          },
        },
      ],
    },
  })

  const [aggregationResults, pipelineValues] = await Promise.all([
    Deal.aggregate<DashboardAggregationResult>(pipeline).allowDiskUse(true).exec(),
    getPipelineValueSummary(auth),
  ])
  const [result] = aggregationResults
  const stageCounts = new Map(
    (result?.byStage ?? []).map(({ _id, count }) => [_id, count] as const),
  )
  const monthlyCounts = new Map<DealOutcome, number>()
  const weeklyCounts = new Map<number, number>()
  for (const row of result?.history ?? []) {
    if (row._id.period === 'month' && row._id.outcome) {
      monthlyCounts.set(row._id.outcome, row.count)
    } else if (row._id.period === 'week' && row._id.weekIndex !== null) {
      weeklyCounts.set(row._id.weekIndex, row.count)
    }
  }

  return {
    generatedAt: currentTime.toISOString(),
    timezone: 'UTC',
    openDeals: {
      count: result?.openCount[0]?.count ?? 0,
      byStage: OPEN_STAGES.map((stage) => ({ stage, count: stageCounts.get(stage) ?? 0 })),
      byOwner: (result?.byOwner ?? []).map((owner) => ({
        ownerSalesRepId: owner.ownerSalesRepId?.toString() ?? null,
        ownerName: owner.ownerName,
        count: owner.count,
      })),
    },
    totalPipelineValue: { value: pipelineValues.totalPipelineValue },
    weightedPipelineValue: { value: pipelineValues.weightedPipelineValue },
    dealsWonThisMonth: monthlyCounts.get('WON') ?? 0,
    dealsLostThisMonth: monthlyCounts.get('LOST') ?? 0,
    dealsWonPerWeek: Array.from({ length: WEEKS_TO_REPORT }, (_, weekIndex) => {
      const weekStart = new Date(chartStart.getTime() + weekIndex * WEEK_MILLISECONDS)
      return {
        weekStart: weekStart.toISOString().slice(0, 10),
        count: weeklyCounts.get(weekIndex) ?? 0,
      }
    }),
  }
}
