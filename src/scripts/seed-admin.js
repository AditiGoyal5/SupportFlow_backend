import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { pool } from '../config/db.js'

const adminSchema = z.object({
  ADMIN_NAME: z.string().trim().min(1).max(100),
  ADMIN_EMAIL: z.string().trim().email().max(255).transform((email) => email.toLowerCase()),
  ADMIN_PASSWORD: z
    .string()
    .min(12)
    .refine((password) => Buffer.byteLength(password, 'utf8') <= 72),
})

async function seedAdmin() {
  const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = adminSchema.parse(process.env)

  const existingResult = await pool.query(
    `SELECT id, role
     FROM users
     WHERE LOWER(email) = $1`,
    [ADMIN_EMAIL],
  )

  if (existingResult.rowCount > 0) {
    if (existingResult.rows[0].role !== 'admin') {
      throw new Error('That email belongs to a non-admin user; refusing to promote it.')
    }

    console.info('An admin with that email already exists; no changes were made.')
    return
  }

  const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 12)
  const insertResult = await pool.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, 'admin')
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [ADMIN_NAME, ADMIN_EMAIL, passwordHash],
  )

  if (insertResult.rowCount > 0) {
    console.info('Admin account created.')
    return
  }

  const conflictingResult = await pool.query(
    `SELECT role
     FROM users
     WHERE LOWER(email) = $1`,
    [ADMIN_EMAIL],
  )

  if (conflictingResult.rows[0]?.role === 'admin') {
    console.info('An admin with that email already exists; no changes were made.')
    return
  }

  throw new Error('Could not create the admin account; the email may already be registered.')
}

try {
  await seedAdmin()
} catch (error) {
  console.error('Admin seed failed:', error)
  process.exitCode = 1
} finally {
  await pool.end()
}
