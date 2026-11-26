import {
  getDashboardStats,
  listAdminTickets,
  updateTicketPriority,
  updateTicketStatus,
} from '../services/admin.service.js'

export async function listTickets(req, res) {
  const result = await listAdminTickets(req.user, req.validatedQuery)
  res.status(200).json(result)
}

export async function patchTicketStatus(req, res) {
  const ticket = await updateTicketStatus(
    req.ticketId,
    req.user,
    req.body.status,
  )
  res.status(200).json({ ticket })
}

export async function patchTicketPriority(req, res) {
  const ticket = await updateTicketPriority(
    req.ticketId,
    req.user,
    req.body.priority,
  )
  res.status(200).json({ ticket })
}

export async function dashboardStats(_req, res) {
  const stats = await getDashboardStats()
  res.status(200).json({ stats })
}
