export default function validateBody(schema) {
  return function validateRequestBody(req, _res, next) {
    const result = schema.safeParse(req.body)

    if (!result.success) {
      return next(result.error)
    }

    req.body = result.data
    next()
  }
}
