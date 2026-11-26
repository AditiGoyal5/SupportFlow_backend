import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import app from '../src/app.js'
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
    '/api/tickets?status=open&priority=high&search=Billing&page=1&limit=1',
    { token: adminToken },
  )
  assert.equal(adminList.response.status, 200)
  assert.equal(adminList.body.pagination.total, 1)
  assert.equal(adminList.body.tickets[0].id, otherTicket.id)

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

  const adminCannotEditDescription = await request(`/api/tickets/${ownerTicket.id}`, {
    method: 'PATCH',
    token: adminToken,
    body: { description: 'Admin edits are limited to management fields.' },
  })
  assert.equal(adminCannotEditDescription.response.status, 400)

  const adminPatch = await request(`/api/tickets/${ownerTicket.id}`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'resolved', priority: 'urgent' },
  })
  assert.equal(adminPatch.response.status, 200)
  assert.equal(adminPatch.body.ticket.status, 'resolved')
  assert.equal(adminPatch.body.ticket.priority, 'urgent')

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
    `SELECT event_type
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
})

test('admin ticket APIs require an admin JWT and update only the requested field', async () => {
  const [ownerToken, userToken, adminToken] = tokens

  const created = await request('/api/tickets', {
    method: 'POST',
    token: ownerToken,
    body: {
      title: 'Admin API marker ticket',
      description: 'Verify status and priority updates are independent.',
      category: 'technical',
      priority: 'low',
    },
  })
  assert.equal(created.response.status, 201)
  const ticket = created.body.ticket
  createdTicketIds.push(ticket.id)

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

  const priorityUpdate = await request(
    `/api/admin/tickets/${ticket.id}/priority`,
    { method: 'PATCH', token: adminToken, body: { priority: 'high' } },
  )
  assert.equal(priorityUpdate.response.status, 200)
  assert.equal(priorityUpdate.body.ticket.status, 'in_progress')
  assert.equal(priorityUpdate.body.ticket.priority, 'high')
  assert.equal(priorityUpdate.body.ticket.title, ticket.title)
  assert.equal(priorityUpdate.body.ticket.description, ticket.description)

  const adminList = await request(
    '/api/admin/tickets?status=in_progress&priority=high&search=Admin%20API&page=1&limit=1',
    { token: adminToken },
  )
  assert.equal(adminList.response.status, 200)
  assert.equal(adminList.body.pagination.total, 1)
  assert.equal(adminList.body.tickets[0].id, ticket.id)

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

  const adminComments = await request(`/api/tickets/${ticket.id}/comments`, {
    token: adminToken,
  })
  assert.equal(adminComments.response.status, 200)
  assert.equal(adminComments.body.comments.length, 2)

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
  assert.ok(activities[0].timestamp)
  assert.equal(activities[1].metadata.commentId, ownerComment.body.comment.id)
  assert.equal(activities[1].metadata.content, 'I can reproduce this issue.')
  assert.equal(activities[2].actor_id, testUsers[2].id)
  assert.equal(
    new Set(activities.map((activity) => activity.id)).size,
    activities.length,
  )
})
