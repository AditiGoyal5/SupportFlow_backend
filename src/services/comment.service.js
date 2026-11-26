import AppError from '../utils/app-error.js'
import withTransaction from '../utils/with-transaction.js'
import { emitTicketEvent, ticketEventTypes } from '../events/ticket-events.js'
import { pool } from '../config/db.js'
import { getTicket } from './ticket.service.js'

const COMMENT_COLUMNS =
  'c.id, c.ticket_id, c.author_user_id, c.body AS content, u.name AS author_name, c.created_at'
const COMMENT_RETURNING_COLUMNS =
  'id, ticket_id, author_user_id, body AS content, created_at'

export async function listTicketComments(user, ticketId) {
  await getTicket(user, ticketId)
  const result = await pool.query(
    `SELECT ${COMMENT_COLUMNS}
     FROM comments c
     LEFT JOIN users u ON u.id = c.author_user_id
     WHERE c.ticket_id = $1
     ORDER BY c.created_at ASC, c.id ASC`,
    [ticketId],
  )

  return result.rows
}

export async function createTicketComment(user, ticketId, content) {
  return withTransaction(async (client) => {
    const ticketResult =
      user.role === 'admin'
        ? await client.query(
            `SELECT id
             FROM tickets
             WHERE id = $1
             FOR UPDATE`,
            [ticketId],
          )
        : await client.query(
            `SELECT id
             FROM tickets
             WHERE id = $1 AND (created_by = $2 OR assigned_to = $2)
             FOR UPDATE`,
            [ticketId, user.id],
          )

    if (ticketResult.rowCount === 0) {
      throw new AppError(404, 'Ticket not found')
    }

    const result = await client.query(
      `INSERT INTO comments (ticket_id, author_user_id, body)
       VALUES ($1, $2, $3)
       RETURNING ${COMMENT_RETURNING_COLUMNS}`,
      [ticketId, user.id, content],
    )

    const comment = { ...result.rows[0], author_name: user.name }
    await emitTicketEvent(ticketEventTypes.COMMENT_ADDED, {
      transactionClient: client,
      ticketId,
      actorId: user.id,
      metadata: {
        commentId: comment.id,
        content: comment.content,
      },
    })

    return comment
  })
}
