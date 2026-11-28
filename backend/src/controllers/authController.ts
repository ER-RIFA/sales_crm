import type { Request, Response } from 'express'
import { HttpError } from '../errors/HttpError.ts'
import { User } from '../models/User.ts'
import { login, register } from '../services/authService.ts'
import { loginSchema, registerSchema } from '../validators/authValidators.ts'

function validationDetails(issues: Array<{ path: PropertyKey[]; message: string }>) {
  return issues.map((issue) => ({
    field: issue.path.map(String).join('.'),
    message: issue.message,
  }))
}

export async function registerUser(request: Request, response: Response): Promise<void> {
  const parsed = registerSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({
      error: 'Invalid registration details.',
      details: validationDetails(parsed.error.issues),
    })
    return
  }

  const user = await register(parsed.data)
  response.status(201).json({ user })
}

export async function loginUser(request: Request, response: Response): Promise<void> {
  const parsed = loginSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({
      error: 'Invalid login details.',
      details: validationDetails(parsed.error.issues),
    })
    return
  }

  response.json(await login(parsed.data))
}

export async function getCurrentUser(request: Request, response: Response): Promise<void> {
  if (!request.auth) {
    throw new HttpError('Authentication required.', 401)
  }

  const user = await User.findById(request.auth.userId)
    .select('name email role createdAt updatedAt')
    .lean()

  if (!user) {
    throw new HttpError('Authentication required.', 401)
  }

  response.json({
    user: {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    },
  })
}
