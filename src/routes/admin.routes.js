import { Router } from 'express'
import {
  dashboardStats,
  listTickets,
  patchTicketPriority,
  patchTicketStatus,
  listUsers,
  patchUserRole,
} from '../controllers/admin.controller.js'
import authenticate from '../middleware/authenticate.js'
import authorizeAdmin from '../middleware/authorize-admin.js'
import validateBody from '../middleware/validate-body.js'
import validateQuery from '../middleware/validate-query.js'
import validateTicketId from '../middleware/validate-ticket-id.js'
import {
  adminTicketListQuerySchema,
  updateTicketPrioritySchema,
  updateTicketStatusSchema,
  updateUserRoleSchema,
} from '../validators/admin-ticket.schemas.js'

const adminRouter = Router()

adminRouter.use(authenticate, authorizeAdmin)
adminRouter.param('id', validateTicketId)

adminRouter.get(
  '/tickets',
  validateQuery(adminTicketListQuerySchema),
  listTickets,
)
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
adminRouter.get('/users', listUsers)
adminRouter.patch(
  '/users/:id/role',
  validateBody(updateUserRoleSchema),
  patchUserRole,
)

export default adminRouter
