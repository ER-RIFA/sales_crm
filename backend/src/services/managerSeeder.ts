import bcrypt from 'bcryptjs'
import { User } from '../models/User.ts'

export interface ManagerSeedInput {
  name: string
  email: string
  password: string
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  )
}

export async function ensureManagerAccount(input: ManagerSeedInput): Promise<'created' | 'exists'> {
  const email = input.email.trim().toLowerCase()
  const existing = await User.findOne({ email }).select('role')

  if (existing) {
    if (existing.role !== 'MANAGER') {
      throw new Error('The configured manager email belongs to a non-manager account.')
    }
    return 'exists'
  }

  try {
    await User.create({
      name: input.name.trim(),
      email,
      passwordHash: await bcrypt.hash(input.password, 12),
      role: 'MANAGER',
    })
    return 'created'
  } catch (error) {
    if (!isDuplicateKeyError(error)) {
      throw error
    }

    const concurrentUser = await User.findOne({ email }).select('role')
    if (concurrentUser?.role === 'MANAGER') {
      return 'exists'
    }

    throw new Error('Unable to create the configured manager account.')
  }
}
