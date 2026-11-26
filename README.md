# SupportFlow server

## Ticket activity events

The Express app initializes the in-process ticket event listeners once. Ticket, admin, and comment services emit `ticket.created`, `ticket.updated`, `ticket.status_changed`, `ticket.resolved`, and `comment.added` only after their database write succeeds. The listener writes event metadata to `activity_logs.details` using the same PostgreSQL transaction client. If the activity insert fails, the transaction rolls back both the business change and its activity record.

Node.js `EventEmitter` is process-local, not a durable queue: it does not distribute events across instances, retain pending events across restarts, or replay them. The current awaited database listener and shared transaction keep committed ticket/comment changes consistent with their activity rows, but future asynchronous or external consumers should use a durable outbox and queue/worker.
