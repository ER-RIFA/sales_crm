import { z } from 'zod'

const bcryptPasswordLength = (password: string) => Buffer.byteLength(password, 'utf8') <= 72

const passwordSchema = z
  .string()
  .min(8, 'must be at least 8 characters')
  .refine(bcryptPasswordLength, 'must be at most 72 bytes')

const loginPasswordSchema = z.string().min(1).refine(
  bcryptPasswordLength,
  'must be at most 72 bytes',
)

export const registerSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    email: z.string().trim().max(254).email().transform((email) => email.toLowerCase()),
    password: passwordSchema,
  })
  .strict()

export const loginSchema = z
  .object({
    email: z.string().trim().max(254).email().transform((email) => email.toLowerCase()),
    password: loginPasswordSchema,
  })
  .strict()

export const userRoleSchema = z.enum(['MANAGER', 'SALES_REP'])

export type RegisterInput = z.infer<typeof registerSchema>
export type LoginInput = z.infer<typeof loginSchema>
