import { z } from 'zod'
import {
  ticketListQuerySchema,
  ticketPriorities,
  ticketStatuses,
} from './ticket.schemas.js'

export const adminTicketListQuerySchema = ticketListQuerySchema
  .extend({
    sortBy: z.enum(['created_at', 'updated_at', 'priority']).default('created_at'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict()

export const updateTicketStatusSchema = z
  .object({
    status: z.enum(ticketStatuses),
  })
  .strict()

export const updateTicketPrioritySchema = z
  .object({
    priority: z.enum(ticketPriorities),
  })
  .strict()

export const updateUserRoleSchema = z
  .object({
    role: z.enum(['user', 'admin']),
  })
  .strict()
