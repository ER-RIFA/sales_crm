import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { env } from '../config/env.ts'
import { HttpError } from '../errors/HttpError.ts'
import { User, type UserDocument, type UserRole } from '../models/User.ts'
import type { LoginInput, RegisterInput } from '../validators/authValidators.ts'

export interface SafeUser {
  id: string
  name: string
  email: string
  role: UserRole
  createdAt: Date
  updatedAt: Date
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12)
}

function toSafeUser(user: UserDocument): SafeUser {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  }
}

function isDuplicateEmailError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  )
}

export async function register(input: RegisterInput): Promise<SafeUser> {
  const passwordHash = await hashPassword(input.password)

  try {
    const user = await User.create({
      name: input.name,
      email: input.email,
      passwordHash,
      role: 'SALES_REP',
    })
    return toSafeUser(user)
  } catch (error) {
    if (isDuplicateEmailError(error)) {
      throw new HttpError('An account with this email already exists.', 409)
    }
    throw error
  }
}

export async function login(
  input: LoginInput,
): Promise<{ token: string; user: SafeUser }> {
  const user = await User.findOne({ email: input.email }).select('+passwordHash')

  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
    throw new HttpError('Invalid email or password.', 401)
  }

  const token = jwt.sign(
    { role: user.role },
    env.JWT_SECRET,
    { subject: user._id.toString(), expiresIn: env.JWT_EXPIRY, algorithm: 'HS256' },
  )

  return { token, user: toSafeUser(user) }
}
