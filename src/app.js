import cors from 'cors'
import express from 'express'
import { env } from './config/env.js'
import { initializeTicketEvents } from './events/ticket-events.js'
import errorHandler from './middleware/error-handler.js'
import notFoundHandler from './middleware/not-found.js'
import requestLogger from './middleware/request-logger.js'
import authRouter from './routes/auth.routes.js'
import healthRouter from './routes/health.routes.js'
import ticketRouter from './routes/ticket.routes.js'
import adminRouter from './routes/admin.routes.js'

initializeTicketEvents()

const app = express()

app.use(requestLogger)
app.use(cors({ origin: env.CLIENT_ORIGIN }))
app.use(express.json({ limit: '1mb' }))

app.use('/api/auth', authRouter)
app.use('/api/health', healthRouter)
app.use('/api/tickets', ticketRouter)
app.use('/api/admin', adminRouter)

app.use(notFoundHandler)
app.use(errorHandler)

export default app
