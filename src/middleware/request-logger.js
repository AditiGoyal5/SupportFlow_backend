export default function requestLogger(req, res, next) {
  const startedAt = Date.now()
  const path = req.originalUrl.split('?')[0]

  res.on('finish', () => {
    console.info(
      `${req.method} ${path} ${res.statusCode} ${Date.now() - startedAt}ms`,
    )
  })

  next()
}
