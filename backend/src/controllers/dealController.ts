import type { Request, Response } from 'express'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { HttpError } from '../errors/HttpError.ts'
import {
  addDealCollaborator,
  addDealNote,
  bulkAdvanceDeals,
  bulkReassignDeals,
  createDeal,
  deleteDeal,
  exportDealsCsv,
  getDeal,
  listDealCollaborators,
  listDealCollaboratorOptions,
  listDealActivityFeed,
  listDealActivity,
  listDeals,
  removeDealCollaborator,
  reopenDeal,
  transitionDealStage,
  updateDeal,
} from '../services/dealService.ts'
import {
  addDealNoteSchema,
  bulkAdvanceDealsSchema,
  bulkReassignDealsSchema,
  createDealSchema,
  listDealsQuerySchema,
  listDealActivityQuerySchema,
  reopenDealSchema,
  transitionDealStageSchema,
  updateDealSchema,
} from '../validators/dealValidators.ts'
import { addCollaboratorSchema } from '../validators/collaboratorValidators.ts'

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

function getDealId(request: Request): string {
  const { dealId } = request.params
  if (typeof dealId !== 'string') {
    throw new HttpError('Invalid deal ID.', 400)
  }
  return dealId
}

export async function createDealRecord(request: Request, response: Response): Promise<void> {
  const parsed = createDealSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({
      error: 'Invalid deal details.',
      details: validationDetails(parsed.error.issues),
    })
    return
  }

  const deal = await createDeal(parsed.data, getAuth(request))
  response.status(201).json({ deal })
}

export async function listDealRecords(request: Request, response: Response): Promise<void> {
  const parsed = listDealsQuerySchema.safeParse(request.query)
  if (!parsed.success) {
    response.status(400).json({
      error: 'Invalid Deal list query.',
      details: validationDetails(parsed.error.issues),
    })
    return
  }

  const result = await listDeals(parsed.data, getAuth(request))
  response.json(result)
}

export async function bulkReassignDealsRecord(
  request: Request,
  response: Response,
): Promise<void> {
  const parsed = bulkReassignDealsSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({
      error: 'Invalid bulk Deal reassignment.',
      details: validationDetails(parsed.error.issues),
    })
    return
  }

  response.json(await bulkReassignDeals(parsed.data, getAuth(request)))
}

export async function bulkAdvanceDealsRecord(
  request: Request,
  response: Response,
): Promise<void> {
  const parsed = bulkAdvanceDealsSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({
      error: 'Invalid bulk Deal stage request.',
      details: validationDetails(parsed.error.issues),
    })
    return
  }

  response.json(await bulkAdvanceDeals(parsed.data, getAuth(request)))
}

export async function exportDealsCsvRecord(
  request: Request,
  response: Response,
): Promise<void> {
  const auth = getAuth(request)
  response.status(200)
  response.setHeader('Content-Type', 'text/csv; charset=utf-8')
  response.setHeader('Content-Disposition', 'attachment; filename="deals.csv"')
  await pipeline(Readable.from(exportDealsCsv(auth)), response)
}

export async function getDealRecord(request: Request, response: Response): Promise<void> {
  const deal = await getDeal(getDealId(request), getAuth(request))
  response.json({ deal })
}

export async function addDealNoteRecord(request: Request, response: Response): Promise<void> {
  const parsed = addDealNoteSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({
      error: 'Invalid Deal note.',
      details: validationDetails(parsed.error.issues),
    })
    return
  }

  const activity = await addDealNote(getDealId(request), parsed.data, getAuth(request))
  response.status(201).json({ activity })
}

export async function listDealActivityRecords(
  request: Request,
  response: Response,
): Promise<void> {
  const activities = await listDealActivity(getDealId(request), getAuth(request))
  response.json({ activities })
}

export async function listDealActivityFeedRecords(
  request: Request,
  response: Response,
): Promise<void> {
  const parsed = listDealActivityQuerySchema.safeParse(request.query)
  if (!parsed.success) {
    response.status(400).json({
      error: 'Invalid Deal activity query.',
      details: validationDetails(parsed.error.issues),
    })
    return
  }

  response.json(await listDealActivityFeed(parsed.data, getAuth(request)))
}

export async function updateDealRecord(request: Request, response: Response): Promise<void> {
  const parsed = updateDealSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({
      error: 'Invalid deal details.',
      details: validationDetails(parsed.error.issues),
    })
    return
  }

  const deal = await updateDeal(getDealId(request), parsed.data, getAuth(request))
  response.json({ deal })
}

export async function transitionDealStageRecord(
  request: Request,
  response: Response,
): Promise<void> {
  const parsed = transitionDealStageSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({
      error: 'Invalid Deal stage transition.',
      details: validationDetails(parsed.error.issues),
    })
    return
  }

  const deal = await transitionDealStage(getDealId(request), parsed.data, getAuth(request))
  response.json({ deal })
}

export async function reopenDealRecord(request: Request, response: Response): Promise<void> {
  const parsed = reopenDealSchema.safeParse(request.body ?? {})
  if (!parsed.success) {
    response.status(400).json({
      error: 'Invalid Deal reopen request.',
      details: validationDetails(parsed.error.issues),
    })
    return
  }

  const deal = await reopenDeal(getDealId(request), getAuth(request))
  response.json({ deal })
}

export async function deleteDealRecord(request: Request, response: Response): Promise<void> {
  await deleteDeal(getDealId(request), getAuth(request))
  response.sendStatus(204)
}

export async function listDealCollaboratorRecords(
  request: Request,
  response: Response,
): Promise<void> {
  const collaborators = await listDealCollaborators(getDealId(request), getAuth(request))
  response.json({ collaborators })
}

export async function listDealCollaboratorOptionsRecord(
  request: Request,
  response: Response,
): Promise<void> {
  const users = await listDealCollaboratorOptions(getDealId(request), getAuth(request))
  response.json({ users })
}

export async function addDealCollaboratorRecord(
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

  const collaborator = await addDealCollaborator(
    getDealId(request),
    parsed.data,
    getAuth(request),
  )
  response.status(201).json({ collaborator })
}

export async function removeDealCollaboratorRecord(
  request: Request,
  response: Response,
): Promise<void> {
  const { salesRepId } = request.params
  if (typeof salesRepId !== 'string') {
    throw new HttpError('Invalid Sales Rep ID.', 400)
  }
  await removeDealCollaborator(getDealId(request), salesRepId, getAuth(request))
  response.sendStatus(204)
}
