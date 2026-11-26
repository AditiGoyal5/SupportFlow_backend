import AppError from '../utils/app-error.js'

export default function authorizeAdmin(req, _res, next) {
  if (req.user?.role !== 'admin') {
    return next(new AppError(403, 'Admin access required'))
  }

  next()
}
