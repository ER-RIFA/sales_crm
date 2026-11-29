import type { Request, Response } from 'express'
import { HttpError } from '../errors/HttpError.ts'
import { getDashboard } from '../services/dashboardService.ts'

export async function getDashboardRecord(request: Request, response: Response): Promise<void> {
  if (!request.auth) {
    throw new HttpError('Authentication required.', 401)
  }

  const generatedAt = new Date()
  response.json(await getDashboard(request.auth, generatedAt))
}
