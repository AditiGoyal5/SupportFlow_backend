import { pool } from '../config/db.js'
import { getTicket } from './ticket.service.js'

export async function listTicketActivity(user, ticketId) {
  await getTicket(user, ticketId)
  const result = await pool.query(
    `SELECT
       activity.id,
       activity.ticket_id,
       activity.actor_user_id AS actor_id,
       users.name AS actor_name,
       activity.event_type,
       activity.created_at,
       activity.created_at AS timestamp,
       activity.details AS metadata
     FROM activity_logs activity
     LEFT JOIN users ON users.id = activity.actor_user_id
     WHERE activity.ticket_id = $1
     ORDER BY activity.created_at ASC, activity.id ASC`,
    [ticketId],
  )

  return result.rows
}
