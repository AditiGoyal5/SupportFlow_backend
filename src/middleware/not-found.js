import AppError from '../utils/app-error.js'

export default function notFoundHandler(req, _res, next) {
  next(new AppError(404, `Route ${req.method} ${req.path} not found`))
}
