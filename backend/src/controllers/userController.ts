import type { Request, Response } from 'express'
import { listSalesRepOptions } from '../services/userService.ts'

export async function listSalesRepOptionsRecord(
  _request: Request,
  response: Response,
): Promise<void> {
  const users = await listSalesRepOptions()
  response.json({ users })
}
