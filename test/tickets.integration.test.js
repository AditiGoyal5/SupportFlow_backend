import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import jwt from 'jsonwebtoken'
import app from '../src/app.js'
import { env } from '../src/config/env.js'
import { pool } from '../src/config/db.js'
import { createAccessToken } from '../src/utils/jwt.js'

const createdTicketIds = []
let testUsers
let tokens
let server
let baseUrl

async function createTestUser(role) {
  const result = await pool.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, $4)
     RETURNING id, name, email, role, created_at`,
    [`Ticket Test ${role}`, `ticket-${randomUUID()}@example.test`, 'test-only', role],
  )

  return result.rows[0]
}

before(async () => {
  const [owner, other, admin] = await Promise.all([
    createTestUser('user'),
    createTestUser('user'),
    createTestUser('admin'),
  ])
  testUsers = [owner, other, admin]
  tokens = testUsers.map(createAccessToken)
  server = app.listen(0)

  await new Promise((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })

  baseUrl = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  try {
    if (testUsers) {
      const userIds = testUsers.map((user) => user.id)
      await pool.query(
        `DELETE FROM activity_logs
         WHERE actor_user_id = ANY($1::uuid[])
            OR ticket_id = ANY($2::uuid[])`,
        [userIds, createdTicketIds],
      )
      await pool.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [userIds])
    }
  } finally {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()))
      })
    }
    await pool.end()
  }
})

async function request(path, { method = 'GET', token, body } = {}) {
  const headers = {}
  if (token) {
    headers.authorization = `Bearer ${token}`
  }
  if (body !== undefined) {
    headers['content-type'] = 'application/json'
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()

  return {
    response,
    body: text ? JSON.parse(text) : null,
  }
}

test('ticket endpoints enforce ownership, role rules, filters, and activity history', async () => {
  const [ownerToken, otherToken, adminToken] = tokens

  const unauthorizedList = await request('/api/tickets')
  assert.equal(unauthorizedList.response.status, 401)

  const ownerTicketResponse = await request('/api/tickets', {
    method: 'POST',
    token: ownerToken,
    body: {
      title: 'Cannot sign in',
      description: 'Sign-in fails after password reset.',
    },
  })
  assert.equal(ownerTicketResponse.response.status, 201)
  const ownerTicket = ownerTicketResponse.body.ticket
  createdTicketIds.push(ownerTicket.id)
  assert.equal(ownerTicket.status, 'open')
  assert.equal(ownerTicket.priority, 'medium')
  assert.equal(ownerTicket.category, 'general')

  const attemptedOwnerOverride = await request('/api/tickets', {
    method: 'POST',
    token: ownerToken,
    body: {
      title: 'Forged owner',
      description: 'Should be rejected.',
      user_id: testUsers[1].id,
    },
  })
  assert.equal(attemptedOwnerOverride.response.status, 400)

  const otherTicketResponse = await request('/api/tickets', {
    method: 'POST',
    token: otherToken,
    body: {
      title: 'Billing invoice issue',
      description: 'The invoice total looks incorrect.',
      category: 'billing',
      priority: 'high',
    },
  })
  assert.equal(otherTicketResponse.response.status, 201)
  const otherTicket = otherTicketResponse.body.ticket
  createdTicketIds.push(otherTicket.id)

  const ownerList = await request('/api/tickets?limit=1&page=1', {
    token: ownerToken,
  })
  assert.equal(ownerList.response.status, 200)
  assert.equal(ownerList.body.pagination.total, 1)
  assert.equal(ownerList.body.pagination.limit, 1)
  assert.deepEqual(ownerList.body.tickets.map((ticket) => ticket.id), [ownerTicket.id])

  const adminList = await request(
    '/api/tickets?status=open&priority=high&category=billing&search=invoice%20total&page=1&limit=1',
    { token: adminToken },
  )
  assert.equal(adminList.response.status, 200)
  assert.equal(adminList.body.pagination.total, 1)
  assert.equal(adminList.body.tickets[0].id, otherTicket.id)

  const userScopedList = await request(
    `/api/tickets?user_id=${testUsers[1].id}`,
    { token: ownerToken },
  )
  assert.equal(userScopedList.response.status, 400)

  const invalidFilter = await request('/api/tickets?status=unknown', {
    token: adminToken,
  })
  assert.equal(invalidFilter.response.status, 400)

  const invalidId = await request('/api/tickets/not-a-uuid', {
    token: ownerToken,
  })
  assert.equal(invalidId.response.status, 400)

  const ownerCannotReadOtherTicket = await request(`/api/tickets/${otherTicket.id}`, {
    token: ownerToken,
  })
  assert.equal(ownerCannotReadOtherTicket.response.status, 404)

  const otherCannotReadOwnerTicket = await request(`/api/tickets/${ownerTicket.id}`, {
    token: otherToken,
  })
  assert.equal(otherCannotReadOwnerTicket.response.status, 404)

  const otherCannotEditOwnerTicket = await request(
    `/api/tickets/${ownerTicket.id}`,
    {
      method: 'PATCH',
      token: otherToken,
      body: { title: 'Unauthorized edit attempt' },
    },
  )
  assert.equal(otherCannotEditOwnerTicket.response.status, 404)

  const adminCanReadOtherTicket = await request(`/api/tickets/${otherTicket.id}`, {
    token: adminToken,
  })
  assert.equal(adminCanReadOtherTicket.response.status, 200)
  assert.equal(adminCanReadOtherTicket.body.ticket.id, otherTicket.id)

  const ownerPatch = await request(`/api/tickets/${ownerTicket.id}`, {
    method: 'PATCH',
    token: ownerToken,
    body: { title: 'Cannot sign in after reset', category: 'account' },
  })
  assert.equal(ownerPatch.response.status, 200)
  assert.equal(ownerPatch.body.ticket.title, 'Cannot sign in after reset')

  const ownerCannotChangePriority = await request(`/api/tickets/${ownerTicket.id}`, {
    method: 'PATCH',
    token: ownerToken,
    body: { priority: 'urgent' },
  })
  assert.equal(ownerCannotChangePriority.response.status, 400)

  const ownerCannotChangeStatus = await request(`/api/tickets/${ownerTicket.id}`, {
    method: 'PATCH',
    token: ownerToken,
    body: { status: 'resolved' },
  })
  assert.equal(ownerCannotChangeStatus.response.status, 400)

  const adminCanEditDescription = await request(`/api/tickets/${ownerTicket.id}`, {
    method: 'PATCH',
    token: adminToken,
    body: { description: 'Admin edits are limited to management fields.' },
  })
  assert.equal(adminCanEditDescription.response.status, 200)
  assert.equal(
    adminCanEditDescription.body.ticket.description,
    'Admin edits are limited to management fields.',
  )

  const adminCannotBypassManagementRoutes = await request(
    `/api/tickets/${ownerTicket.id}`,
    {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'resolved', priority: 'urgent' },
    },
  )
  assert.equal(adminCannotBypassManagementRoutes.response.status, 400)

  const adminStatusUpdate = await request(
    `/api/admin/tickets/${ownerTicket.id}/status`,
    {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'resolved' },
    },
  )
  assert.equal(adminStatusUpdate.response.status, 200)

  const adminPriorityUpdate = await request(
    `/api/admin/tickets/${ownerTicket.id}/priority`,
    {
      method: 'PATCH',
      token: adminToken,
      body: { priority: 'urgent' },
    },
  )
  assert.equal(adminPriorityUpdate.response.status, 200)

  const ownerCannotEditResolvedTicket = await request(`/api/tickets/${ownerTicket.id}`, {
    method: 'PATCH',
    token: ownerToken,
    body: { title: 'Late change' },
  })
  assert.equal(ownerCannotEditResolvedTicket.response.status, 409)

  const ownerCannotDeleteResolvedTicket = await request(`/api/tickets/${ownerTicket.id}`, {
    method: 'DELETE',
    token: ownerToken,
  })
  assert.equal(ownerCannotDeleteResolvedTicket.response.status, 409)

  const events = await pool.query(
    `SELECT event_type, details
     FROM activity_logs
     WHERE ticket_id = $1`,
    [ownerTicket.id],
  )
  assert.deepEqual(
    new Set(events.rows.map((event) => event.event_type)),
    new Set([
      'ticket.created',
      'ticket.updated',
      'ticket.status_changed',
      'ticket.resolved',
    ]),
  )
  const createdEvent = events.rows.find(
    (event) => event.event_type === 'ticket.created',
  )
  assert.deepEqual(createdEvent.details, {
    title: ownerTicket.title,
    category: ownerTicket.category,
    priority: ownerTicket.priority,
  })
  const detailsUpdateEvent = events.rows.find(
    (event) =>
      event.event_type === 'ticket.updated' &&
      event.details.changedFields.includes('title'),
  )
  assert.ok(detailsUpdateEvent)
  const statusEvent = events.rows.find(
    (event) => event.event_type === 'ticket.status_changed',
  )
  assert.deepEqual(statusEvent.details, {
    oldStatus: 'open',
    newStatus: 'resolved',
  })
  const priorityEvent = events.rows.find(
    (event) =>
      event.event_type === 'ticket.updated' &&
      event.details.changedFields.includes('priority'),
  )
  assert.equal(priorityEvent.details.oldPriority, 'medium')
  assert.equal(priorityEvent.details.newPriority, 'urgent')

  const ownerDeleteTicketResponse = await request('/api/tickets', {
    method: 'POST',
    token: ownerToken,
    body: { title: 'Temporary ticket', description: 'Delete this open ticket.' },
  })
  assert.equal(ownerDeleteTicketResponse.response.status, 201)
  const ownerDeleteTicket = ownerDeleteTicketResponse.body.ticket
  createdTicketIds.push(ownerDeleteTicket.id)

  const otherCannotDeleteOwnerTicket = await request(
    `/api/tickets/${ownerDeleteTicket.id}`,
    { method: 'DELETE', token: otherToken },
  )
  assert.equal(otherCannotDeleteOwnerTicket.response.status, 404)

  const ownerDelete = await request(`/api/tickets/${ownerDeleteTicket.id}`, {
    method: 'DELETE',
    token: ownerToken,
  })
  assert.equal(ownerDelete.response.status, 204)

  const deletedTicket = await request(`/api/tickets/${ownerDeleteTicket.id}`, {
    token: ownerToken,
  })
  assert.equal(deletedTicket.response.status, 404)

  const adminDelete = await request(`/api/tickets/${ownerTicket.id}`, {
    method: 'DELETE',
    token: adminToken,
  })
  assert.equal(adminDelete.response.status, 204)

  const adminDeletedTicket = await request(`/api/tickets/${ownerTicket.id}`, {
    token: adminToken,
  })
  assert.equal(adminDeletedTicket.response.status, 404)
})

test('admin ticket APIs require an admin JWT and update only the requested field', async () => {
  const [ownerToken, userToken, adminToken] = tokens

  const marker = randomUUID()
  const created = await request('/api/tickets', {
    method: 'POST',
    token: ownerToken,
    body: {
      title: 'Admin API marker ticket',
      description: `Verify status and priority updates are independent: ${marker}`,
      category: 'technical',
      priority: 'low',
    },
  })
  assert.equal(created.response.status, 201)
  const ticket = created.body.ticket
  createdTicketIds.push(ticket.id)

  const secondCreated = await request('/api/tickets', {
    method: 'POST',
    token: userToken,
    body: {
      title: 'Second admin sorting marker',
      description: `Also verify admin sorting: ${marker}`,
      category: 'technical',
      priority: 'urgent',
    },
  })
  assert.equal(secondCreated.response.status, 201)
  const secondTicket = secondCreated.body.ticket
  createdTicketIds.push(secondTicket.id)

  const noToken = await request('/api/admin/tickets')
  assert.equal(noToken.response.status, 401)

  const userList = await request('/api/admin/tickets', { token: userToken })
  const userStats = await request('/api/admin/dashboard/stats', {
    token: userToken,
  })
  const userStatusUpdate = await request(`/api/admin/tickets/${ticket.id}/status`, {
    method: 'PATCH',
    token: userToken,
    body: { status: 'in_progress' },
  })
  const userPriorityUpdate = await request(
    `/api/admin/tickets/${ticket.id}/priority`,
    { method: 'PATCH', token: userToken, body: { priority: 'high' } },
  )
  assert.equal(userList.response.status, 403)
  assert.equal(userStats.response.status, 403)
  assert.equal(userStatusUpdate.response.status, 403)
  assert.equal(userPriorityUpdate.response.status, 403)

  const badStatusBody = await request(`/api/admin/tickets/${ticket.id}/status`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'in_progress', priority: 'high' },
  })
  const badPriority = await request(`/api/admin/tickets/${ticket.id}/priority`, {
    method: 'PATCH',
    token: adminToken,
    body: { priority: 'critical' },
  })
  assert.equal(badStatusBody.response.status, 400)
  assert.equal(badPriority.response.status, 400)

  const activityCountBeforeUpdates = await pool.query(
    `SELECT COUNT(*)::int AS total
     FROM activity_logs
     WHERE ticket_id = ANY($1::uuid[])`,
    [[ticket.id, secondTicket.id]],
  )

  const statusUpdate = await request(`/api/admin/tickets/${ticket.id}/status`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'in_progress' },
  })
  assert.equal(statusUpdate.response.status, 200)
  assert.equal(statusUpdate.body.ticket.status, 'in_progress')
  assert.equal(statusUpdate.body.ticket.priority, 'low')
  assert.equal(statusUpdate.body.ticket.title, ticket.title)
  assert.equal(statusUpdate.body.ticket.description, ticket.description)

  const unchangedStatusUpdate = await request(
    `/api/admin/tickets/${ticket.id}/status`,
    {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'in_progress' },
    },
  )
  assert.equal(unchangedStatusUpdate.response.status, 200)
  assert.equal(
    unchangedStatusUpdate.body.ticket.updated_at,
    statusUpdate.body.ticket.updated_at,
  )

  const priorityUpdate = await request(
    `/api/admin/tickets/${ticket.id}/priority`,
    { method: 'PATCH', token: adminToken, body: { priority: 'high' } },
  )
  assert.equal(priorityUpdate.response.status, 200)
  assert.equal(priorityUpdate.body.ticket.status, 'in_progress')
  assert.equal(priorityUpdate.body.ticket.priority, 'high')
  assert.equal(priorityUpdate.body.ticket.title, ticket.title)
  assert.equal(priorityUpdate.body.ticket.description, ticket.description)

  const unchangedPriorityUpdate = await request(
    `/api/admin/tickets/${ticket.id}/priority`,
    {
      method: 'PATCH',
      token: adminToken,
      body: { priority: 'high' },
    },
  )
  assert.equal(unchangedPriorityUpdate.response.status, 200)
  assert.equal(
    unchangedPriorityUpdate.body.ticket.updated_at,
    priorityUpdate.body.ticket.updated_at,
  )

  const activityCountAfterUpdates = await pool.query(
    `SELECT COUNT(*)::int AS total
     FROM activity_logs
     WHERE ticket_id = ANY($1::uuid[])`,
    [[ticket.id, secondTicket.id]],
  )
  assert.equal(
    activityCountAfterUpdates.rows[0].total,
    activityCountBeforeUpdates.rows[0].total + 2,
  )

  const allAdminTickets = await request('/api/admin/tickets?limit=100', {
    token: adminToken,
  })
  assert.equal(allAdminTickets.response.status, 200)
  const allAdminTicketIds = new Set(
    allAdminTickets.body.tickets.map((item) => item.id),
  )
  assert.equal(allAdminTicketIds.has(ticket.id), true)
  assert.equal(allAdminTicketIds.has(secondTicket.id), true)

  const adminList = await request(
    `/api/admin/tickets?status=in_progress&priority=high&category=technical&search=${marker}&page=1&limit=1&sortBy=updated_at&sortOrder=desc`,
    { token: adminToken },
  )
  assert.equal(adminList.response.status, 200)
  assert.equal(adminList.body.pagination.total, 1)
  assert.equal(adminList.body.pagination.page, 1)
  assert.equal(adminList.body.pagination.limit, 1)
  assert.equal(adminList.body.pagination.totalPages, 1)
  assert.equal(adminList.body.tickets[0].id, ticket.id)
  assert.equal(adminList.body.tickets[0].creator_name, testUsers[0].name)
  assert.equal(adminList.body.tickets[0].creator_email, testUsers[0].email)

  const sortedByPriority = await request(
    `/api/admin/tickets?category=technical&search=${marker}&page=1&limit=10&sortBy=priority&sortOrder=asc`,
    { token: adminToken },
  )
  assert.equal(sortedByPriority.response.status, 200)
  assert.equal(sortedByPriority.body.pagination.total, 2)
  assert.deepEqual(
    sortedByPriority.body.tickets.map((item) => item.id),
    [ticket.id, secondTicket.id],
  )

  const sortedByCreatedAt = await request(
    `/api/admin/tickets?category=technical&search=${marker}&page=1&limit=10&sortBy=created_at&sortOrder=asc`,
    { token: adminToken },
  )
  assert.equal(sortedByCreatedAt.response.status, 200)

  const invalidSortField = await request(
    `/api/admin/tickets?sortBy=priority%20DESC`,
    { token: adminToken },
  )
  const invalidSortOrder = await request(
    '/api/admin/tickets?sortOrder=sideways',
    { token: adminToken },
  )
  assert.equal(invalidSortField.response.status, 400)
  assert.equal(invalidSortOrder.response.status, 400)

  const statusOnlyFilter = await request(
    `/api/admin/tickets?status=in_progress&search=${marker}`,
    { token: adminToken },
  )
  const priorityOnlyFilter = await request(
    `/api/admin/tickets?priority=high&search=${marker}`,
    { token: adminToken },
  )
  assert.equal(statusOnlyFilter.response.status, 200)
  assert.deepEqual(
    statusOnlyFilter.body.tickets.map((item) => item.id),
    [ticket.id],
  )
  assert.equal(priorityOnlyFilter.response.status, 200)
  assert.deepEqual(
    priorityOnlyFilter.body.tickets.map((item) => item.id),
    [ticket.id],
  )

  const injectionSearch = await request(
    `/api/admin/tickets?search=${encodeURIComponent("' OR 1=1 --")}`,
    { token: adminToken },
  )
  assert.equal(injectionSearch.response.status, 200)
  assert.equal(
    injectionSearch.body.tickets.some(
      (item) => item.id === ticket.id || item.id === secondTicket.id,
    ),
    false,
  )

  const invalidTicketId = await request(
    '/api/admin/tickets/not-a-uuid/status',
    {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'closed' },
    },
  )
  assert.equal(invalidTicketId.response.status, 400)

  const statsResponse = await request('/api/admin/dashboard/stats', {
    token: adminToken,
  })
  assert.equal(statsResponse.response.status, 200)
  const stats = statsResponse.body.stats
  assert.equal(
    stats.total,
    stats.open + stats.in_progress + stats.resolved + stats.closed,
  )
  assert.equal(
    stats.total,
    stats.priority.low +
      stats.priority.medium +
      stats.priority.high +
      stats.priority.urgent,
  )
  assert.equal(stats.resolved_total, stats.resolved)
  assert.equal(
    stats.open_and_in_progress_total,
    stats.open + stats.in_progress,
  )
  assert.ok(stats.total >= 1)

  const missingStatusTicket = await request(
    `/api/admin/tickets/${randomUUID()}/status`,
    { method: 'PATCH', token: adminToken, body: { status: 'closed' } },
  )
  const missingPriorityTicket = await request(
    `/api/admin/tickets/${randomUUID()}/priority`,
    { method: 'PATCH', token: adminToken, body: { priority: 'urgent' } },
  )
  assert.equal(missingStatusTicket.response.status, 404)
  assert.equal(missingPriorityTicket.response.status, 404)
})

test('comments and activity are ticket-scoped and persist comment.added events', async () => {
  const [ownerToken, otherToken, adminToken] = tokens
  const created = await request('/api/tickets', {
    method: 'POST',
    token: ownerToken,
    body: {
      title: 'Comment timeline marker',
      description: 'Verify the activity timeline.',
    },
  })
  assert.equal(created.response.status, 201)
  const ticket = created.body.ticket
  createdTicketIds.push(ticket.id)

  const emptyComments = await request(`/api/tickets/${ticket.id}/comments`, {
    token: ownerToken,
  })
  assert.equal(emptyComments.response.status, 200)
  assert.deepEqual(emptyComments.body.comments, [])

  const emptyContent = await request(`/api/tickets/${ticket.id}/comments`, {
    method: 'POST',
    token: ownerToken,
    body: { content: '   ' },
  })
  assert.equal(emptyContent.response.status, 400)

  const invalidComment = await request(`/api/tickets/${ticket.id}/comments`, {
    method: 'POST',
    token: ownerToken,
    body: { content: 'A valid comment', role: 'admin' },
  })
  assert.equal(invalidComment.response.status, 400)

  const ownerComment = await request(`/api/tickets/${ticket.id}/comments`, {
    method: 'POST',
    token: ownerToken,
    body: { content: 'I can reproduce this issue.' },
  })
  assert.equal(ownerComment.response.status, 201)
  assert.equal(ownerComment.body.comment.content, 'I can reproduce this issue.')
  assert.equal(ownerComment.body.comment.author_user_id, testUsers[0].id)
  assert.equal(ownerComment.body.comment.author_name, testUsers[0].name)
  assert.ok(ownerComment.body.comment.created_at)

  const otherCannotReadComments = await request(
    `/api/tickets/${ticket.id}/comments`,
    { token: otherToken },
  )
  const otherCannotReadActivity = await request(
    `/api/tickets/${ticket.id}/activity`,
    { token: otherToken },
  )
  const otherCannotComment = await request(`/api/tickets/${ticket.id}/comments`, {
    method: 'POST',
    token: otherToken,
    body: { content: 'Unauthorized comment.' },
  })
  assert.equal(otherCannotReadComments.response.status, 404)
  assert.equal(otherCannotReadActivity.response.status, 404)
  assert.equal(otherCannotComment.response.status, 404)

  const adminComment = await request(`/api/tickets/${ticket.id}/comments`, {
    method: 'POST',
    token: adminToken,
    body: { content: 'Thanks, we are investigating.' },
  })
  assert.equal(adminComment.response.status, 201)
  assert.equal(adminComment.body.comment.author_user_id, testUsers[2].id)
  assert.equal(adminComment.body.comment.author_name, testUsers[2].name)

  const adminComments = await request(`/api/tickets/${ticket.id}/comments`, {
    token: adminToken,
  })
  assert.equal(adminComments.response.status, 200)
  assert.equal(adminComments.body.comments.length, 2)
  assert.ok(
    new Date(adminComments.body.comments[0].created_at) <=
      new Date(adminComments.body.comments[1].created_at),
  )
  assert.ok(
    adminComments.body.comments.every((comment) => comment.author_name),
  )

  const activityResponse = await request(`/api/tickets/${ticket.id}/activity`, {
    token: ownerToken,
  })
  assert.equal(activityResponse.response.status, 200)
  const activities = activityResponse.body.activities
  assert.deepEqual(
    activities.map((activity) => activity.event_type),
    ['ticket.created', 'comment.added', 'comment.added'],
  )
  assert.equal(activities[0].ticket_id, ticket.id)
  assert.equal(activities[0].actor_id, testUsers[0].id)
  assert.equal(activities[0].actor_name, testUsers[0].name)
  assert.ok(activities[0].created_at)
  assert.ok(activities[0].timestamp)
  assert.equal(activities[1].metadata.commentId, ownerComment.body.comment.id)
  assert.equal(activities[1].metadata.content, 'I can reproduce this issue.')
  assert.equal(activities[2].actor_id, testUsers[2].id)
  assert.equal(
    new Set(activities.map((activity) => activity.id)).size,
    activities.length,
  )

  const adminActivityResponse = await request(
    `/api/tickets/${ticket.id}/activity`,
    { token: adminToken },
  )
  assert.equal(adminActivityResponse.response.status, 200)
  assert.deepEqual(
    adminActivityResponse.body.activities.map((activity) => activity.id),
    activities.map((activity) => activity.id),
  )
})

test('ticket APIs reject invalid fields and missing, malformed, or expired JWTs', async () => {
  const [ownerToken] = tokens
  const expiredToken = jwt.sign(
    { role: 'user' },
    env.JWT_SECRET,
    {
      algorithm: 'HS256',
      subject: testUsers[0].id,
      expiresIn: -1,
    },
  )

  const missingToken = await request('/api/tickets')
  const malformedToken = await request('/api/tickets', {
    token: 'not-a-valid-jwt',
  })
  const expired = await request('/api/tickets', { token: expiredToken })
  assert.equal(missingToken.response.status, 401)
  assert.equal(malformedToken.response.status, 401)
  assert.equal(expired.response.status, 401)

  const emptyTitle = await request('/api/tickets', {
    method: 'POST',
    token: ownerToken,
    body: { title: '   ', description: 'A non-empty description.' },
  })
  const emptyDescription = await request('/api/tickets', {
    method: 'POST',
    token: ownerToken,
    body: { title: 'A non-empty title', description: '   ' },
  })
  const invalidPriority = await request('/api/tickets', {
    method: 'POST',
    token: ownerToken,
    body: {
      title: 'Invalid priority test',
      description: 'Priority must be one of the supported values.',
      priority: 'critical',
    },
  })
  assert.equal(emptyTitle.response.status, 400)
  assert.equal(emptyDescription.response.status, 400)
  assert.equal(invalidPriority.response.status, 400)

  const created = await request('/api/tickets', {
    method: 'POST',
    token: ownerToken,
    body: {
      title: 'Invalid status validation test',
      description: 'Admin status endpoint rejects unsupported values.',
    },
  })
  assert.equal(created.response.status, 201)
  createdTicketIds.push(created.body.ticket.id)

  const invalidStatus = await request(
    `/api/admin/tickets/${created.body.ticket.id}/status`,
    {
      method: 'PATCH',
      token: tokens[2],
      body: { status: 'pending' },
    },
  )
  assert.equal(invalidStatus.response.status, 400)
})
