import { Router } from 'express'
import {
  getUsers,
  patchUserRole,
  postUser,
  removeUser,
} from '../controllers/user.controller.js'
import authenticate from '../middleware/authenticate.js'
import authorizeAdmin from '../middleware/authorize-admin.js'
import validateBody from '../middleware/validate-body.js'
import validateUserId from '../middleware/validate-user-id.js'
import {
  createUserSchema,
  updateUserRoleSchema,
} from '../validators/admin-user.schemas.js'

const userRouter = Router()

userRouter.use(authenticate, authorizeAdmin)
userRouter.param('id', validateUserId)

userRouter.get('/', getUsers)
userRouter.post('/', validateBody(createUserSchema), postUser)
userRouter.patch('/:id/role', validateBody(updateUserRoleSchema), patchUserRole)
userRouter.delete('/:id', removeUser)

export default userRouter
