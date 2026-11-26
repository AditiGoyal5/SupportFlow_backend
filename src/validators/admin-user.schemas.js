import { z } from 'zod'
import { registerSchema } from './auth.schemas.js'

export const createUserSchema = registerSchema
  .extend({
    role: z.enum(['user', 'admin']),
  })
  .strict()

export const updateUserRoleSchema = z
  .object({
    role: z.enum(['user', 'admin']),
  })
  .strict()
