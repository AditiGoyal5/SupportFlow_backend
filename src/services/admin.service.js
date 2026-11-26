import AppError from '../utils/app-error.js'
import withTransaction from '../utils/with-transaction.js'
import { emitTicketEvent, ticketEventTypes } from '../events/ticket-events.js'
import { pool } from '../config/db.js'
import { listTickets } from './ticket.service.js'

const TICKET_COLUMNS =
  'id, user_id, title, description, category, priority, status, created_at, updated_at'

export function listAdminTickets(user, filters) {
  return listTickets(user, filters)
}

export async function updateTicketStatus(ticketId, actor, status) {
  const update = await withTransaction(async (client) => {
    const existingResult = await client.query(
      `SELECT ${TICKET_COLUMNS}
       FROM tickets
       WHERE id = $1
       FOR UPDATE`,
      [ticketId],
    )

    if (existingResult.rowCount === 0) {
      throw new AppError(404, 'Ticket not found')
    }

    const existingTicket = existingResult.rows[0]
    if (existingTicket.status === status) {
      return { ticket: existingTicket, event: null }
    }

    const updatedResult = await client.query(
      `UPDATE tickets
       SET status = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING ${TICKET_COLUMNS}`,
      [status, ticketId],
    )
    const updatedTicket = updatedResult.rows[0]

    const events = [
      {
        name: ticketEventTypes.STATUS_CHANGED,
        metadata: { from: existingTicket.status, to: updatedTicket.status },
      },
    ]

    if (updatedTicket.status === 'resolved') {
      events.push({
        name: ticketEventTypes.RESOLVED,
        metadata: { status: updatedTicket.status },
      })
    }

    return { ticket: updatedTicket, events }
  })

  if (update.events) {
    for (const event of update.events) {
      await emitTicketEvent(event.name, {
        ticketId,
        actorId: actor.id,
        metadata: event.metadata,
      })
    }
  }

  return update.ticket
}

export async function updateTicketPriority(ticketId, actor, priority) {
  const update = await withTransaction(async (client) => {
    const existingResult = await client.query(
      `SELECT ${TICKET_COLUMNS}
       FROM tickets
       WHERE id = $1
       FOR UPDATE`,
      [ticketId],
    )

    if (existingResult.rowCount === 0) {
      throw new AppError(404, 'Ticket not found')
    }

    const existingTicket = existingResult.rows[0]
    if (existingTicket.priority === priority) {
      return { ticket: existingTicket, event: null }
    }

    const updatedResult = await client.query(
      `UPDATE tickets
       SET priority = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING ${TICKET_COLUMNS}`,
      [priority, ticketId],
    )
    const updatedTicket = updatedResult.rows[0]

    return {
      ticket: updatedTicket,
      event: {
        name: ticketEventTypes.UPDATED,
        metadata: { changedFields: ['priority'] },
      },
    }
  })

  if (update.event) {
    await emitTicketEvent(update.event.name, {
      ticketId,
      actorId: actor.id,
      metadata: update.event.metadata,
    })
  }

  return update.ticket
}

export async function getDashboardStats() {
  const result = await pool.query(
    `SELECT
       COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE status = 'open')::int AS open,
       COUNT(*) FILTER (WHERE status = 'in_progress')::int AS in_progress,
       COUNT(*) FILTER (WHERE status = 'resolved')::int AS resolved,
       COUNT(*) FILTER (WHERE status = 'closed')::int AS closed,
       COUNT(*) FILTER (WHERE priority = 'low')::int AS priority_low,
       COUNT(*) FILTER (WHERE priority = 'medium')::int AS priority_medium,
       COUNT(*) FILTER (WHERE priority = 'high')::int AS priority_high,
       COUNT(*) FILTER (WHERE priority = 'urgent')::int AS priority_urgent
     FROM tickets`,
  )
  const counts = result.rows[0]

  return {
    total: counts.total,
    open: counts.open,
    in_progress: counts.in_progress,
    resolved: counts.resolved,
    closed: counts.closed,
    priority: {
      low: counts.priority_low,
      medium: counts.priority_medium,
      high: counts.priority_high,
      urgent: counts.priority_urgent,
    },
  }
}
