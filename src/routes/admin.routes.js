import { Router } from 'express'
import {
  dashboardStats,
  listTickets,
  patchTicketPriority,
  patchTicketStatus,
} from '../controllers/admin.controller.js'
import authenticate from '../middleware/authenticate.js'
import authorizeAdmin from '../middleware/authorize-admin.js'
import validateBody from '../middleware/validate-body.js'
import validateQuery from '../middleware/validate-query.js'
import validateTicketId from '../middleware/validate-ticket-id.js'
import {
  updateTicketPrioritySchema,
  updateTicketStatusSchema,
} from '../validators/admin-ticket.schemas.js'
import { ticketListQuerySchema } from '../validators/ticket.schemas.js'

const adminRouter = Router()

adminRouter.use(authenticate, authorizeAdmin)
adminRouter.param('id', validateTicketId)

adminRouter.get('/tickets', validateQuery(ticketListQuerySchema), listTickets)
adminRouter.patch(
  '/tickets/:id/status',
  validateBody(updateTicketStatusSchema),
  patchTicketStatus,
)
adminRouter.patch(
  '/tickets/:id/priority',
  validateBody(updateTicketPrioritySchema),
  patchTicketPriority,
)
adminRouter.get('/dashboard/stats', dashboardStats)

export default adminRouter
