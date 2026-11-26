import { z } from 'zod'

const ticketIdSchema = z.string().uuid()

export default function validateTicketId(req, _res, next, id) {
  const result = ticketIdSchema.safeParse(id)

  if (!result.success) {
    return next(result.error)
  }

  req.ticketId = result.data
  next()
}
