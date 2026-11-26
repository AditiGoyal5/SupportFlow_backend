import { z } from 'zod'
import { ticketPriorities, ticketStatuses } from './ticket.schemas.js'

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
