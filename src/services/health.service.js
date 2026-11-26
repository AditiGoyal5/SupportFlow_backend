import { pool } from '../config/db.js'
import AppError from '../utils/app-error.js'

export async function checkHealth() {
  try {
    await pool.query('SELECT 1')
    return { status: 'ok', database: 'connected' }
  } catch (error) {
    throw new AppError(503, 'Database unavailable', { cause: error })
  }
}
