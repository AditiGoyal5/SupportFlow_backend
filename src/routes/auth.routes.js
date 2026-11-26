import { Router } from 'express'
import { getMe, login, register } from '../controllers/auth.controller.js'
import authenticate from '../middleware/authenticate.js'
import validateBody from '../middleware/validate-body.js'
import { loginSchema, registerSchema } from '../validators/auth.schemas.js'

const authRouter = Router()

authRouter.post('/register', validateBody(registerSchema), register)
authRouter.post('/login', validateBody(loginSchema), login)
authRouter.get('/me', authenticate, getMe)

export default authRouter
