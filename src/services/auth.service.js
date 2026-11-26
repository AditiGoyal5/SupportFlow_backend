import bcrypt from 'bcryptjs'
import { pool } from '../config/db.js'
import AppError from '../utils/app-error.js'
import { createAccessToken } from '../utils/jwt.js'

const SALT_ROUNDS = 12
const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password'

function createAuthResponse(user) {
  return {
    user,
    token: createAccessToken(user),
  }
}

export async function registerUser({ name, email, password }) {
  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS)

  try {
    const result = await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, 'user')
       RETURNING id, name, email, role, created_at`,
      [name, email, passwordHash],
    )

    return createAuthResponse(result.rows[0])
  } catch (error) {
    if (
      error.code === '23505' &&
      error.constraint === 'users_email_lower_unique_idx'
    ) {
      throw new AppError(409, 'Email is already registered', { cause: error })
    }

    throw error
  }
}

export async function loginUser({ email, password }) {
  const result = await pool.query(
    `SELECT id, name, email, role, created_at, password_hash
     FROM users
     WHERE LOWER(email) = $1`,
    [email],
  )
  const user = result.rows[0]

  if (!user) {
    await bcrypt.hash(password, SALT_ROUNDS)
    throw new AppError(401, INVALID_CREDENTIALS_MESSAGE)
  }

  const passwordMatches = await bcrypt.compare(password, user.password_hash)
  if (!passwordMatches) {
    throw new AppError(401, INVALID_CREDENTIALS_MESSAGE)
  }

  const { password_hash: _passwordHash, ...safeUser } = user
  return createAuthResponse(safeUser)
}
