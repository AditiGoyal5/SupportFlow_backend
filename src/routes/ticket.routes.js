import { Router } from 'express'
import {
  create,
  assign,
  getById,
  getAssignableUsers,
  list,
  patch,
  remove,
} from '../controllers/ticket.controller.js'
import {
  createComment,
  listActivity,
  listComments,
} from '../controllers/comment.controller.js'
import authenticate from '../middleware/authenticate.js'
import validateBody from '../middleware/validate-body.js'
import validateQuery from '../middleware/validate-query.js'
import validateTicketId from '../middleware/validate-ticket-id.js'
import { createCommentSchema } from '../validators/comment.schemas.js'
import {
  adminTicketPatchSchema,
  createTicketSchema,
  ticketListQuerySchema,
  userTicketPatchSchema,
} from '../validators/ticket.schemas.js'
import { assignTicketSchema } from '../validators/ticket-assignment.schemas.js'

const ticketRouter = Router()

ticketRouter.use(authenticate)
ticketRouter.param('id', validateTicketId)

ticketRouter.get('/', validateQuery(ticketListQuerySchema), list)
ticketRouter.post('/', validateBody(createTicketSchema), create)
ticketRouter.get('/:id/comments', listComments)
ticketRouter.post(
  '/:id/comments',
  validateBody(createCommentSchema),
  createComment,
)
ticketRouter.get('/:id/activity', listActivity)
ticketRouter.get('/:id/assignable-users', getAssignableUsers)
ticketRouter.patch(
  '/:id/assign',
  validateBody(assignTicketSchema),
  assign,
)
ticketRouter.get('/:id', getById)
ticketRouter.patch(
  '/:id',
  (req, res, next) => {
    const schema =
      req.user.role === 'admin' ? adminTicketPatchSchema : userTicketPatchSchema
    return validateBody(schema)(req, res, next)
  },
  patch,
)
ticketRouter.delete('/:id', remove)

export default ticketRouter
