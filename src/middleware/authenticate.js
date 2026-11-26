import { z } from 'zod'
import { pool } from '../config/db.js'
import AppError from '../utils/app-error.js'
import { verifyAccessToken } from '../utils/jwt.js'
import jwt from 'jsonwebtoken'

const userIdSchema = z.string().uuid()

export default async function authenticate(req, _res, next) {
  const authorization = req.get('authorization') ?? ''
  const match = /^Bearer\s+(\S+)$/i.exec(authorization)

  if (!match) {
    return next(new AppError(401, 'Authentication required'))
  }

  let payload
  try {
    payload = verifyAccessToken(match[1])
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      return next(new AppError(401, 'Invalid or expired token'))
    }
    throw error
  }

  const userId =
    typeof payload === 'object' && payload !== null
      ? userIdSchema.safeParse(payload.sub)
      : null

  if (!userId || !userId.success) {
    return next(new AppError(401, 'Invalid or expired token'))
  }

  const result = await pool.query(
    `SELECT id, name, email, role, created_at
     FROM users
     WHERE id = $1`,
    [userId.data],
  )

  if (result.rowCount === 0) {
    return next(new AppError(401, 'Invalid or expired token'))
  }

  req.user = result.rows[0]
  next()
}
