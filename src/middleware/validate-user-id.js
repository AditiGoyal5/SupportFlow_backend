import { z } from 'zod'

const userIdSchema = z.string().uuid().transform((id) => id.toLowerCase())

export default function validateUserId(req, _res, next, id) {
  const result = userIdSchema.safeParse(id)

  if (!result.success) {
    return next(result.error)
  }

  req.userId = result.data
  next()
}
