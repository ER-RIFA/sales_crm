import { Types, type PipelineStage } from 'mongoose'
import { Deal } from '../models/Deal.ts'
import { DealCollaborator } from '../models/DealCollaborator.ts'
import type { UserRole } from '../models/User.ts'

export function addDealVisibilityStages(
  pipeline: PipelineStage[],
  auth: { userId: string; role: UserRole },
): void {
  if (auth.role === 'MANAGER') {
    return
  }

  const userId = new Types.ObjectId(auth.userId)
  pipeline.push(
    { $match: { ownerSalesRep: userId } },
    {
      $unionWith: {
        coll: DealCollaborator.collection.name,
        pipeline: [
          { $match: { salesRep: userId } },
          {
            $lookup: {
              from: Deal.collection.name,
              localField: 'deal',
              foreignField: '_id',
              as: 'accessibleDeal',
            },
          },
          { $unwind: '$accessibleDeal' },
          { $replaceRoot: { newRoot: '$accessibleDeal' } },
        ],
      },
    },
    { $group: { _id: '$_id', deal: { $first: '$$ROOT' } } },
    { $replaceRoot: { newRoot: '$deal' } },
  )
}
