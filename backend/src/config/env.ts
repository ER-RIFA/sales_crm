import { z } from 'zod'

const environmentSchema = z.object({
  MONGODB_URI: z
    .string()
    .min(1)
    .refine(
      (value) => value.startsWith('mongodb://') || value.startsWith('mongodb+srv://'),
      'must be a MongoDB connection string',
    ),
  JWT_SECRET: z.string().min(32, 'must be at least 32 characters'),
  JWT_EXPIRY: z.coerce.number().int().positive().max(2_592_000).default(3600),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
})

const result = environmentSchema.safeParse(process.env)

if (!result.success) {
  const issues = result.error.issues
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join('; ')
  throw new Error(`Invalid environment configuration: ${issues}`)
}

export const env = result.data
