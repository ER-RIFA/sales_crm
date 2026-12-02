import type { Request, Response } from 'express'
import { HttpError } from '../errors/HttpError.ts'
import { dismissPastDueAlert, listPastDueAlerts } from '../services/pastDueAlertService.ts'
import { getPathObjectId } from './requestValidation.ts'

function getAuth(request: Request) {
  if (!request.auth) {
    throw new HttpError('Authentication required.', 401)
  }
  return request.auth
}

export async function getPastDueAlertsRecord(
  request: Request,
  response: Response,
): Promise<void> {
  const generatedAt = new Date()
  response.json(await listPastDueAlerts(getAuth(request), generatedAt))
}

export async function dismissPastDueAlertRecord(
  request: Request,
  response: Response,
): Promise<void> {
  const dealId = getPathObjectId(request, 'dealId', 'Invalid Deal ID.')
  await dismissPastDueAlert(dealId, getAuth(request), new Date())
  response.sendStatus(204)
}
