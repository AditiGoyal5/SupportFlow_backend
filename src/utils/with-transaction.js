import { pool } from '../config/db.js'

export default async function withTransaction(callback) {
  const client = await pool.connect()
  let releaseError

  try {
    await client.query('BEGIN')
    const result = await callback(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch (rollbackError) {
      console.error('Failed to roll back database transaction', rollbackError)
      releaseError = rollbackError
    }
    throw error
  } finally {
    client.release(releaseError)
  }
}
