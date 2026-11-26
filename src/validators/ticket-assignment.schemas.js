import { z } from 'zod'

export const assignTicketSchema = z
  .object({
    assigned_to: z.string().uuid().nullable(),
  })
  .strict()
