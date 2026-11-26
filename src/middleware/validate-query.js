export default function validateQuery(schema) {
  return function validateRequestQuery(req, _res, next) {
    const result = schema.safeParse(req.query)

    if (!result.success) {
      return next(result.error)
    }

    req.validatedQuery = result.data
    next()
  }
}
