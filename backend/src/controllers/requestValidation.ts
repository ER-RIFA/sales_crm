import type { Request } from 'express'
import { HttpError } from '../errors/HttpError.ts'
import { objectIdSchema } from '../validators/sharedValidators.ts'

export function getPathObjectId(
  request: Request,
  parameter: string,
  errorMessage: string,
): string {
  const parsed = objectIdSchema.safeParse(request.params[parameter])
  if (!parsed.success) {
    throw new HttpError(errorMessage, 400)
  }
  return parsed.data
}
