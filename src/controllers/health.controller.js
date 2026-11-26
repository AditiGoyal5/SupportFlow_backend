import { checkHealth } from '../services/health.service.js'

export async function getHealth(_req, res) {
  const health = await checkHealth()
  res.status(200).json(health)
}
