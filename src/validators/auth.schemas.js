import { z } from 'zod'

const emailSchema = z
  .string()
  .trim()
  .email()
  .max(255)
  .transform((email) => email.toLowerCase())

function passwordSchema(minimumLength) {
  return z
    .string()
    .min(minimumLength)
    .superRefine((password, context) => {
      if (Buffer.byteLength(password, 'utf8') > 72) {
        context.addIssue({
          code: 'custom',
          message: 'Password must be at most 72 bytes',
        })
      }
    })
}

export const registerSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    email: emailSchema,
    password: passwordSchema(8),
  })
  .strict()

export const loginSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema(1),
  })
  .strict()
