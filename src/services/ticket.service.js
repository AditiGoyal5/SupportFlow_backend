import AppError from '../utils/app-error.js'
import withTransaction from '../utils/with-transaction.js'
import { emitTicketEvent, ticketEventTypes } from '../events/ticket-events.js'
import { pool } from '../config/db.js'

const TICKET_COLUMNS =
  'id, user_id, title, description, category, priority, status, created_at, updated_at'

const PATCH_COLUMNS = Object.freeze({
  title: 'title',
  description: 'description',
  category: 'category',
  priority: 'priority',
  status: 'status',
})

function isAdmin(user) {
  return user.role === 'admin'
}

function notFoundError() {
  return new AppError(404, 'Ticket not found')
}

export async function createTicket(user, input) {
  const ticket = await withTransaction(async (client) => {
    const result = await client.query(
      `INSERT INTO tickets (user_id, title, description, category, priority)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING ${TICKET_COLUMNS}`,
      [user.id, input.title, input.description, input.category, input.priority],
    )

    return result.rows[0]
  })

  await emitTicketEvent(ticketEventTypes.CREATED, {
    ticketId: ticket.id,
    actorId: user.id,
    metadata: {
      title: ticket.title,
      category: ticket.category,
      priority: ticket.priority,
    },
  })

  return ticket
}

export async function listTickets(user, filters) {
  const values = []
  const conditions = []

  if (!isAdmin(user)) {
    values.push(user.id)
    conditions.push(`user_id = $${values.length}`)
  }

  if (filters.status) {
    values.push(filters.status)
    conditions.push(`status = $${values.length}`)
  }

  if (filters.priority) {
    values.push(filters.priority)
    conditions.push(`priority = $${values.length}`)
  }

  if (filters.search) {
    values.push(`%${filters.search}%`)
    conditions.push(`title ILIKE $${values.length}`)
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total
     FROM tickets
     ${whereClause}`,
    values,
  )
  const total = countResult.rows[0].total
  const offset = (filters.page - 1) * filters.limit
  const listValues = [...values, filters.limit, offset]
  const result = await pool.query(
    `SELECT ${TICKET_COLUMNS}
     FROM tickets
     ${whereClause}
     ORDER BY created_at DESC, id DESC
     LIMIT $${listValues.length - 1}
     OFFSET $${listValues.length}`,
    listValues,
  )

  return {
    tickets: result.rows,
    pagination: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.ceil(total / filters.limit),
    },
  }
}

export async function getTicket(user, ticketId) {
  const result = isAdmin(user)
    ? await pool.query(
        `SELECT ${TICKET_COLUMNS}
         FROM tickets
         WHERE id = $1`,
        [ticketId],
      )
    : await pool.query(
        `SELECT ${TICKET_COLUMNS}
         FROM tickets
         WHERE id = $1 AND user_id = $2`,
        [ticketId, user.id],
      )

  if (result.rowCount === 0) {
    throw notFoundError()
  }

  return result.rows[0]
}

export async function updateTicket(user, ticketId, changes) {
  const update = await withTransaction(async (client) => {
    const existingResult = isAdmin(user)
      ? await client.query(
          `SELECT ${TICKET_COLUMNS}
           FROM tickets
           WHERE id = $1
           FOR UPDATE`,
          [ticketId],
        )
      : await client.query(
          `SELECT ${TICKET_COLUMNS}
           FROM tickets
           WHERE id = $1 AND user_id = $2
           FOR UPDATE`,
          [ticketId, user.id],
        )

    if (existingResult.rowCount === 0) {
      throw notFoundError()
    }

    const existingTicket = existingResult.rows[0]
    if (!isAdmin(user) && existingTicket.status !== 'open') {
      throw new AppError(409, 'Only open tickets can be edited by their owner')
    }

    const changedFields = Object.entries(changes).filter(
      ([field, value]) => existingTicket[field] !== value,
    )

    if (changedFields.length === 0) {
      return { ticket: existingTicket, events: [] }
    }

    const values = []
    const assignments = changedFields.map(([field, value]) => {
      values.push(value)
      return `${PATCH_COLUMNS[field]} = $${values.length}`
    })
    assignments.push('updated_at = NOW()')
    values.push(ticketId)

    let whereClause = `id = $${values.length}`
    if (!isAdmin(user)) {
      values.push(user.id)
      whereClause += ` AND user_id = $${values.length} AND status = 'open'`
    }

    const result = await client.query(
      `UPDATE tickets
       SET ${assignments.join(', ')}
       WHERE ${whereClause}
       RETURNING ${TICKET_COLUMNS}`,
      values,
    )

    if (result.rowCount === 0) {
      throw new AppError(409, 'Ticket can no longer be edited')
    }

    const updatedTicket = result.rows[0]
    const statusChange = changedFields.find(([field]) => field === 'status')
    const otherChangedFields = changedFields
      .filter(([field]) => field !== 'status')
      .map(([field]) => field)
    const events = []

    if (statusChange) {
      events.push({
        name: ticketEventTypes.STATUS_CHANGED,
        metadata: { from: existingTicket.status, to: updatedTicket.status },
      })

      if (updatedTicket.status === 'resolved') {
        events.push({
          name: ticketEventTypes.RESOLVED,
          metadata: { status: updatedTicket.status },
        })
      }
    }

    if (otherChangedFields.length > 0) {
      events.push({
        name: ticketEventTypes.UPDATED,
        metadata: { changedFields: otherChangedFields },
      })
    }

    return { ticket: updatedTicket, events }
  })

  for (const event of update.events) {
    await emitTicketEvent(event.name, {
      ticketId,
      actorId: user.id,
      metadata: event.metadata,
    })
  }

  return update.ticket
}

export async function deleteTicket(user, ticketId) {
  return withTransaction(async (client) => {
    const existingResult = await client.query(
      `SELECT status
       FROM tickets
       WHERE id = $1 AND user_id = $2
       FOR UPDATE`,
      [ticketId, user.id],
    )

    if (existingResult.rowCount === 0) {
      throw notFoundError()
    }

    if (existingResult.rows[0].status !== 'open') {
      throw new AppError(409, 'Only open tickets can be deleted by their owner')
    }

    await client.query(
      `DELETE FROM tickets
       WHERE id = $1 AND user_id = $2 AND status = 'open'`,
      [ticketId, user.id],
    )
  })
}
