import AppError from '../utils/app-error.js'
import withTransaction from '../utils/with-transaction.js'
import { emitTicketEvent, ticketEventTypes } from '../events/ticket-events.js'
import { pool } from '../config/db.js'

const TICKET_COLUMNS =
  'id, created_by, created_by AS user_id, assigned_to, title, description, category, priority, status, created_at, updated_at'
const LIST_TICKET_COLUMNS =
  't.id, t.created_by, t.created_by AS user_id, t.assigned_to, t.title, t.description, t.category, t.priority, t.status, t.created_at, t.updated_at'
const TICKET_DETAILS_SELECT = `SELECT ${LIST_TICKET_COLUMNS},
       creator.name AS creator_name,
       assignee.name AS assignee_name,
       assignee.role AS assignee_role
     FROM tickets t
     LEFT JOIN users creator ON creator.id = t.created_by
     LEFT JOIN users assignee ON assignee.id = t.assigned_to`
const LIST_SORT_COLUMNS = Object.freeze({
  created_at: 't.created_at',
  updated_at: 't.updated_at',
  priority: 't.priority',
})
const LIST_SORT_DIRECTIONS = Object.freeze({
  asc: 'ASC',
  desc: 'DESC',
})

const PATCH_COLUMNS = Object.freeze({
  title: 'title',
  description: 'description',
  category: 'category',
})

function isAdmin(user) {
  return user.role === 'admin'
}

function notFoundError() {
  return new AppError(404, 'Ticket not found')
}

export async function getTicketRecord(database, ticketId) {
  const result = await database.query(
    `${TICKET_DETAILS_SELECT}
     WHERE t.id = $1`,
    [ticketId],
  )

  return result.rows[0] ?? null
}

export async function createTicket(user, input) {
  if (isAdmin(user)) {
    throw new AppError(403, 'Only users can create support tickets')
  }

  return withTransaction(async (client) => {
    const result = await client.query(
      `INSERT INTO tickets (created_by, title, description, category, priority)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING ${TICKET_COLUMNS}`,
      [user.id, input.title, input.description, input.category, input.priority],
    )

    const ticket = await getTicketRecord(client, result.rows[0].id)
    await emitTicketEvent(ticketEventTypes.CREATED, {
      transactionClient: client,
      ticketId: ticket.id,
      actorId: user.id,
      metadata: {
        title: ticket.title,
        category: ticket.category,
        priority: ticket.priority,
      },
    })

    return ticket
  })
}

export async function listTickets(
  user,
  filters,
  { includeCreator = false, sortBy = 'created_at', sortOrder = 'desc' } = {},
) {
  const values = []
  const conditions = []

  if (!isAdmin(user)) {
    values.push(user.id)
    conditions.push(
      `(t.created_by = $${values.length} OR t.assigned_to = $${values.length})`,
    )
  }

  if (filters.status) {
    values.push(filters.status)
    conditions.push(`t.status = $${values.length}`)
  }

  if (filters.priority) {
    values.push(filters.priority)
    conditions.push(`t.priority = $${values.length}`)
  }

  if (filters.category) {
    values.push(filters.category)
    conditions.push(`t.category = $${values.length}`)
  }

  if (filters.search) {
    values.push(`%${filters.search}%`)
    conditions.push(
      `(t.title ILIKE $${values.length} OR t.description ILIKE $${values.length})`,
    )
  }

  const sortColumnKey = includeCreator ? sortBy : 'created_at'
  const sortDirectionKey = includeCreator ? sortOrder : 'desc'
  const sortColumn = Object.hasOwn(LIST_SORT_COLUMNS, sortColumnKey)
    ? LIST_SORT_COLUMNS[sortColumnKey]
    : null
  const sortDirection = Object.hasOwn(
    LIST_SORT_DIRECTIONS,
    sortDirectionKey,
  )
    ? LIST_SORT_DIRECTIONS[sortDirectionKey]
    : null
  if (!sortColumn || !sortDirection) {
    throw new AppError(400, 'Invalid sort field or direction')
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total
     FROM tickets t
     ${whereClause}`,
    values,
  )
  const total = countResult.rows[0].total
  const offset = (filters.page - 1) * filters.limit
  const listValues = [...values, filters.limit, offset]
  const creatorColumns = includeCreator
    ? ', creator.name AS creator_name, creator.email AS creator_email'
    : ''
  const creatorJoin = includeCreator
    ? 'LEFT JOIN users creator ON creator.id = t.created_by'
    : ''
  const result = await pool.query(
    `SELECT ${LIST_TICKET_COLUMNS},
            assignee.name AS assignee_name,
            assignee.role AS assignee_role${creatorColumns}
     FROM tickets t
     ${creatorJoin}
     LEFT JOIN users assignee ON assignee.id = t.assigned_to
     ${whereClause}
     ORDER BY ${sortColumn} ${sortDirection}, t.id DESC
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
        `${TICKET_DETAILS_SELECT}
         WHERE t.id = $1`,
        [ticketId],
      )
    : await pool.query(
        `${TICKET_DETAILS_SELECT}
         WHERE t.id = $1 AND (t.created_by = $2 OR t.assigned_to = $2)`,
        [ticketId, user.id],
      )

  if (result.rowCount === 0) {
    throw notFoundError()
  }

  return result.rows[0]
}

export async function listAssignableUsers(user, ticketId) {
  const ticketResult = isAdmin(user)
    ? await pool.query('SELECT id FROM tickets WHERE id = $1', [ticketId])
    : await pool.query(
        `SELECT id
         FROM tickets
         WHERE id = $1 AND assigned_to = $2`,
        [ticketId, user.id],
      )

  if (ticketResult.rowCount === 0) {
    throw notFoundError()
  }

  const result = await pool.query(
    `SELECT id, name, role
     FROM users
     WHERE role = 'admin'
     ORDER BY name, id`,
  )

  return result.rows
}

export async function assignTicket(user, ticketId, assignedTo) {
  return withTransaction(async (client) => {
    const existingResult = isAdmin(user)
      ? await client.query(
          `SELECT id, assigned_to
           FROM tickets
           WHERE id = $1
           FOR UPDATE`,
          [ticketId],
        )
      : await client.query(
          `SELECT id, assigned_to
           FROM tickets
           WHERE id = $1 AND assigned_to = $2
           FOR UPDATE`,
          [ticketId, user.id],
        )

    if (existingResult.rowCount === 0) {
      throw notFoundError()
    }

    if (assignedTo === null && !isAdmin(user)) {
      throw new AppError(403, 'Only admins can unassign tickets')
    }

    const existingTicket = existingResult.rows[0]
    const newAssigneeResult = assignedTo
      ? await client.query(
          'SELECT name, role FROM users WHERE id = $1',
          [assignedTo],
        )
      : null

    if (assignedTo && newAssigneeResult.rowCount === 0) {
      throw new AppError(404, 'Assignee not found')
    }
    if (assignedTo && newAssigneeResult.rows[0].role !== 'admin') {
      throw new AppError(400, 'Tickets can only be assigned to admins')
    }

    if (existingTicket.assigned_to === assignedTo) {
      return getTicketRecord(client, ticketId)
    }

    const previousAssigneeResult = existingTicket.assigned_to
      ? await client.query(
          'SELECT name FROM users WHERE id = $1',
          [existingTicket.assigned_to],
        )
      : null

    await client.query(
      `UPDATE tickets
       SET assigned_to = $1, updated_at = NOW()
       WHERE id = $2`,
      [assignedTo, ticketId],
    )

    await emitTicketEvent(ticketEventTypes.ASSIGNED, {
      transactionClient: client,
      ticketId,
      actorId: user.id,
      metadata: {
        previousAssignee: existingTicket.assigned_to,
        previousAssigneeName: previousAssigneeResult?.rows[0]?.name ?? null,
        newAssignee: assignedTo,
        newAssigneeName: newAssigneeResult?.rows[0]?.name ?? null,
      },
    })

    return getTicketRecord(client, ticketId)
  })
}

export async function updateTicket(user, ticketId, changes) {
  return withTransaction(async (client) => {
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
           WHERE id = $1 AND created_by = $2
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
      return getTicketRecord(client, ticketId)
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
      whereClause += ` AND created_by = $${values.length} AND status = 'open'`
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
    await emitTicketEvent(ticketEventTypes.UPDATED, {
      transactionClient: client,
      ticketId,
      actorId: user.id,
      metadata: { changedFields: changedFields.map(([field]) => field) },
    })

    return getTicketRecord(client, updatedTicket.id)
  })
}

export async function deleteTicket(user, ticketId) {
  return withTransaction(async (client) => {
    const existingResult = isAdmin(user)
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
           WHERE id = $1 AND created_by = $2
           FOR UPDATE`,
          [ticketId, user.id],
        )

    if (existingResult.rowCount === 0) {
      throw notFoundError()
    }

    if (isAdmin(user)) {
      await client.query('DELETE FROM tickets WHERE id = $1', [ticketId])
    } else {
      await client.query(
        `DELETE FROM tickets
         WHERE id = $1 AND created_by = $2`,
        [ticketId, user.id],
      )
    }
  })
}
