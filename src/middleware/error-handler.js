import { ZodError } from 'zod'

export default function errorHandler(error, _req, res, next) {
  if (res.headersSent) {
    return next(error)
  }

  const isValidationError = error instanceof ZodError
  const isMalformedJson = error.type === 'entity.parse.failed'
  const candidateStatus = error.statusCode ?? error.status
  const statusCode =
    isValidationError || isMalformedJson
      ? 400
      : Number.isInteger(candidateStatus) && candidateStatus >= 400 && candidateStatus <= 599
        ? candidateStatus
        : 500

  if (statusCode >= 500) {
    console.error(error)
  }

  const message =
    statusCode >= 500 && !error.isOperational
      ? 'Internal server error'
      : isValidationError
        ? 'Validation failed'
        : isMalformedJson
          ? 'Invalid JSON request body'
          : error.message
  const response = { error: { message } }

  if (isValidationError) {
    response.error.details = error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }))
  }

  res.status(statusCode).json(response)
}
