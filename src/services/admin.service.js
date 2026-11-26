import AppError from '../utils/app-error.js'
import withTransaction from '../utils/with-transaction.js'
import { emitTicketEvent, ticketEventTypes } from '../events/ticket-events.js'
import { pool } from '../config/db.js'
import { getTicketRecord, listTickets } from './ticket.service.js'

const TICKET_COLUMNS =
  'id, created_by, created_by AS user_id, assigned_to, title, description, category, priority, status, created_at, updated_at'
const ADMIN_TICKET_COLUMNS = Object.freeze({
  status: 'status',
  priority: 'priority',
})

export function listAdminTickets(user, filters) {
  return listTickets(user, filters, {
    includeCreator: true,
    sortBy: filters.sortBy,
    sortOrder: filters.sortOrder,
  })
}

async function updateManagedTicketField(ticketId, field, actor, value) {
  const column = Object.hasOwn(ADMIN_TICKET_COLUMNS, field)
    ? ADMIN_TICKET_COLUMNS[field]
    : null

  if (!column) {
    throw new TypeError('Unsupported admin ticket field')
  }

  return withTransaction(async (client) => {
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
    if (existingTicket[field] === value) {
      return getTicketRecord(client, ticketId)
    }

    const updatedResult = await client.query(
      `UPDATE tickets
       SET ${column} = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING ${TICKET_COLUMNS}`,
      [value, ticketId],
    )
    const updatedTicket = updatedResult.rows[0]

    if (field === 'status') {
      const metadata = {
        oldStatus: existingTicket.status,
        newStatus: updatedTicket.status,
      }
      await emitTicketEvent(ticketEventTypes.STATUS_CHANGED, {
        transactionClient: client,
        ticketId,
        actorId: actor.id,
        metadata,
      })

      if (updatedTicket.status === 'resolved') {
        await emitTicketEvent(ticketEventTypes.RESOLVED, {
          transactionClient: client,
          ticketId,
          actorId: actor.id,
          metadata,
        })
      }
    } else {
      await emitTicketEvent(ticketEventTypes.UPDATED, {
        transactionClient: client,
        ticketId,
        actorId: actor.id,
        metadata: {
          changedFields: ['priority'],
          oldPriority: existingTicket.priority,
          newPriority: updatedTicket.priority,
        },
      })
    }

    return getTicketRecord(client, updatedTicket.id)
  })
}

export function updateTicketStatus(ticketId, actor, status) {
  return updateManagedTicketField(ticketId, 'status', actor, status)
}

export function updateTicketPriority(ticketId, actor, priority) {
  return updateManagedTicketField(ticketId, 'priority', actor, priority)
}

export async function getDashboardStats() {
  const result = await pool.query(
    `SELECT
       COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE status = 'open')::int AS open,
       COUNT(*) FILTER (WHERE status = 'in_progress')::int AS in_progress,
       COUNT(*) FILTER (WHERE status = 'resolved')::int AS resolved,
       COUNT(*) FILTER (WHERE status = 'closed')::int AS closed,
       COUNT(*) FILTER (
         WHERE status IN ('open', 'in_progress')
       )::int AS open_and_in_progress,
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
    resolved_total: counts.resolved,
    open_and_in_progress_total: counts.open_and_in_progress,
    closed: counts.closed,
    priority: {
      low: counts.priority_low,
      medium: counts.priority_medium,
      high: counts.priority_high,
      urgent: counts.priority_urgent,
    },
  }
}

export async function listAdminUsers() {
  const result = await pool.query(
    `SELECT id, name, email, role, created_at, updated_at
     FROM users
     ORDER BY created_at DESC`,
  )
  return result.rows
}

export async function updateUserRole(userId, actorId, role) {
  if (userId === actorId && role !== 'admin') {
    throw new AppError(400, 'You cannot remove your own admin role')
  }

  const result = await pool.query(
    `UPDATE users
     SET role = $1, updated_at = NOW()
     WHERE id = $2
     RETURNING id, name, email, role, created_at, updated_at`,
    [role, userId],
  )

  if (result.rowCount === 0) {
    throw new AppError(404, 'User not found')
  }

  return result.rows[0]
}
