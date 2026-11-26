import { pool } from '../config/db.js'
import { getTicket } from './ticket.service.js'

export async function listTicketActivity(user, ticketId) {
  await getTicket(user, ticketId)
  const result = await pool.query(
    `SELECT
       id,
       ticket_id,
       actor_user_id AS actor_id,
       event_type,
       created_at AS timestamp,
       details AS metadata
     FROM activity_logs
     WHERE ticket_id = $1
     ORDER BY created_at ASC, id ASC`,
    [ticketId],
  )

  return result.rows
}
