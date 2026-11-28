import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import mongoose from 'mongoose'
import { z } from 'zod'
import { connectToDatabase } from './database.ts'
import { ensureManagerAccount } from './services/managerSeeder.ts'

const seedEnvironmentSchema = z.object({
  MANAGER_NAME: z.string().trim().min(1).max(100),
  MANAGER_EMAIL: z.string().trim().email(),
  MANAGER_PASSWORD: z.string().min(8).refine(
    (password) => Buffer.byteLength(password, 'utf8') <= 72,
    'must be at most 72 bytes',
  ),
})

export async function runManagerSeed(): Promise<'created' | 'exists'> {
  const parsed = seedEnvironmentSchema.safeParse(process.env)
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path.join('.')).join(', ')
    throw new Error(`Missing or invalid manager seed environment fields: ${fields}`)
  }

  await connectToDatabase()
  return ensureManagerAccount({
    name: parsed.data.MANAGER_NAME,
    email: parsed.data.MANAGER_EMAIL.toLowerCase(),
    password: parsed.data.MANAGER_PASSWORD,
  })
}

async function main(): Promise<void> {
  try {
    const result = await runManagerSeed()
    console.log(result === 'created' ? 'Manager account created.' : 'Manager account already exists; no changes made.')
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Manager seeding failed.')
    process.exitCode = 1
  } finally {
    await mongoose.disconnect()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  void main()
}
