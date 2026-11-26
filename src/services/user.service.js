import bcrypt from 'bcryptjs'
import { pool } from '../config/db.js'
import AppError from '../utils/app-error.js'

const SALT_ROUNDS = 12
const USER_COLUMNS = 'id, name, email, role, created_at, updated_at'

export async function listUsers() {
  const result = await pool.query(
    `SELECT ${USER_COLUMNS}
     FROM users
     ORDER BY created_at DESC`,
  )
  return result.rows
}

export async function createUser({ name, email, password, role }) {
  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS)

  try {
    const result = await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, $4)
       RETURNING ${USER_COLUMNS}`,
      [name, email, passwordHash, role],
    )
    return result.rows[0]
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

export async function updateUserRole(userId, role, actorId) {
  if (userId === actorId) {
    throw new AppError(400, 'You cannot change your own role')
  }

  const result = await pool.query(
    `UPDATE users
     SET role = $1, updated_at = NOW()
     WHERE id = $2
     RETURNING ${USER_COLUMNS}`,
    [role, userId],
  )

  if (result.rowCount === 0) {
    throw new AppError(404, 'User not found')
  }

  return result.rows[0]
}

export async function deleteUser(userId, actorId) {
  if (userId === actorId) {
    throw new AppError(400, 'You cannot delete your own account')
  }

  const result = await pool.query(
    'DELETE FROM users WHERE id = $1 RETURNING id',
    [userId],
  )

  if (result.rowCount === 0) {
    throw new AppError(404, 'User not found')
  }
}
