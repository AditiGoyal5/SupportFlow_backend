import { EventEmitter } from 'node:events'
import { pool } from '../config/db.js'
import AppError from '../utils/app-error.js'

export const ticketEventTypes = Object.freeze({
  CREATED: 'ticket.created',
  UPDATED: 'ticket.updated',
  STATUS_CHANGED: 'ticket.status_changed',
  RESOLVED: 'ticket.resolved',
  COMMENT_ADDED: 'comment.added',
})

const ticketEventEmitter = new EventEmitter()

async function persistActivityLog(event) {
  await pool.query(
    `INSERT INTO activity_logs
       (ticket_id, actor_user_id, event_type, details, created_at)
     VALUES ($1, $2, $3, $4::jsonb, $5)`,
    [
      event.ticketId,
      event.actorId,
      event.name,
      JSON.stringify(event.metadata),
      event.timestamp,
    ],
  )
}

for (const eventName of Object.values(ticketEventTypes)) {
  ticketEventEmitter.on(eventName, (event, complete) => {
    persistActivityLog(event).then(
      () => complete(),
      (error) => complete(error),
    )
  })
}

export function emitTicketEvent(name, event) {
  if (!Object.values(ticketEventTypes).includes(name)) {
    return Promise.reject(new Error(`Unknown ticket event: ${name}`))
  }

  const payload = {
    ...event,
    name,
    timestamp: new Date().toISOString(),
    metadata: event.metadata ?? {},
  }

  return new Promise((resolve, reject) => {
    let completed = false
    const complete = (error) => {
      if (completed) {
        return
      }

      completed = true
      if (error) {
        reject(
          new AppError(503, 'Ticket activity could not be recorded', {
            cause: error,
          }),
        )
        return
      }

      resolve(payload)
    }

    const emitted = ticketEventEmitter.emit(name, payload, complete)
    if (!emitted) {
      complete(new Error(`No activity listener registered for ${name}`))
    }
  })
}
