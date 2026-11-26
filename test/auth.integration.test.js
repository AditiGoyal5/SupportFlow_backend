import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { after, test } from 'node:test'
import jwt from 'jsonwebtoken'
import app from '../src/app.js'
import { pool } from '../src/config/db.js'
import { env } from '../src/config/env.js'
import authorizeAdmin from '../src/middleware/authorize-admin.js'

const server = app.listen(0)
await new Promise((resolve, reject) => {
  server.once('listening', resolve)
  server.once('error', reject)
})

const baseUrl = `http://127.0.0.1:${server.address().port}`
const email = `supportflow-${randomUUID()}@example.test`
const password = `A!${randomBytes(24).toString('base64url')}`
let createdUserId

after(async () => {
  try {
    if (createdUserId) {
      await pool.query('DELETE FROM users WHERE id = $1', [createdUserId])
    }
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
    await pool.end()
  }
})

async function postJson(path, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

  return { response, body: await response.json() }
}

function expirySeconds(value) {
  const [, amount, unit] = /^([1-9]\d*)([smhd])$/.exec(value)
  const multiplier = { s: 1, m: 60, h: 3600, d: 86400 }[unit]
  return Number(amount) * multiplier
}

test('register, login, and /me return safe user data', async () => {
  const escalatedRegistration = await postJson('/api/auth/register', {
    name: 'SupportFlow Test',
    email,
    password,
    role: 'admin',
  })
  assert.equal(escalatedRegistration.response.status, 400)

  const registration = await postJson('/api/auth/register', {
    name: 'SupportFlow Test',
    email,
    password,
  })
  assert.equal(registration.response.status, 201)
  assert.equal(registration.body.user.role, 'user')
  assert.equal('password_hash' in registration.body.user, false)
  assert.equal(typeof registration.body.token, 'string')
  const tokenClaims = jwt.decode(registration.body.token)
  assert.equal(tokenClaims.exp - tokenClaims.iat, expirySeconds(env.JWT_EXPIRES_IN))
  createdUserId = registration.body.user.id

  const duplicate = await postJson('/api/auth/register', {
    name: 'SupportFlow Test',
    email: email.toUpperCase(),
    password,
  })
  assert.equal(duplicate.response.status, 409)

  const invalidPassword = await postJson('/api/auth/login', {
    email,
    password: `${password}wrong`,
  })
  const unknownEmail = await postJson('/api/auth/login', {
    email: email.replace('@', '+unknown@'),
    password,
  })
  assert.equal(invalidPassword.response.status, 401)
  assert.equal(unknownEmail.response.status, 401)
  assert.equal(invalidPassword.body.error.message, 'Invalid email or password')
  assert.equal(unknownEmail.body.error.message, 'Invalid email or password')

  const login = await postJson('/api/auth/login', { email, password })
  assert.equal(login.response.status, 200)
  assert.equal('password_hash' in login.body.user, false)

  const unauthenticated = await fetch(`${baseUrl}/api/auth/me`)
  assert.equal(unauthenticated.status, 401)

  const invalidToken = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { authorization: 'Bearer invalid-token' },
  })
  assert.equal(invalidToken.status, 401)

  const expiredToken = jwt.sign(
    { role: 'user' },
    env.JWT_SECRET,
    { algorithm: 'HS256', subject: createdUserId, expiresIn: -1 },
  )
  const expired = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { authorization: `Bearer ${expiredToken}` },
  })
  assert.equal(expired.status, 401)

  const meResponse = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { authorization: `Bearer ${login.body.token}` },
  })
  const me = await meResponse.json()
  assert.equal(meResponse.status, 200)
  assert.equal(me.user.id, createdUserId)
  assert.equal(me.user.role, 'user')
  assert.equal('password_hash' in me.user, false)

  const healthResponse = await fetch(`${baseUrl}/api/health`)
  const health = await healthResponse.json()
  assert.equal(healthResponse.status, 200)
  assert.equal(health.database, 'connected')
})

test('admin authorization rejects regular users', () => {
  let forwardedError
  let continued = false

  authorizeAdmin({ user: { role: 'user' } }, {}, (error) => {
    forwardedError = error
  })
  authorizeAdmin({ user: { role: 'admin' } }, {}, () => {
    continued = true
  })

  assert.equal(forwardedError.statusCode, 403)
  assert.equal(continued, true)
})
