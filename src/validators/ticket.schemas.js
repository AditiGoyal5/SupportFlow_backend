import { z } from 'zod'

export const ticketStatuses = ['open', 'in_progress', 'resolved', 'closed']
export const ticketPriorities = ['low', 'medium', 'high', 'urgent']

const categorySchema = z.string().trim().min(1).max(50)

export const createTicketSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().min(1).max(10_000),
    category: categorySchema.default('general'),
    priority: z.enum(ticketPriorities).default('medium'),
  })
  .strict()

export const userTicketPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().min(1).max(10_000).optional(),
    category: categorySchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one field to update',
  })

export const adminTicketPatchSchema = z
  .object({
    status: z.enum(ticketStatuses).optional(),
    priority: z.enum(ticketPriorities).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one management field to update',
  })

export const ticketListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1_000_000_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(ticketStatuses).optional(),
    priority: z.enum(ticketPriorities).optional(),
    search: z.string().trim().min(1).max(100).optional(),
  })
  .strict()
