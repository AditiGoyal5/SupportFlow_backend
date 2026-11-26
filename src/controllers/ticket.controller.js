import {
  createTicket,
  deleteTicket,
  getTicket,
  listAssignableUsers,
  listTickets,
  assignTicket,
  updateTicket,
} from '../services/ticket.service.js'

export async function create(req, res) {
  const ticket = await createTicket(req.user, req.body)
  res.status(201).json({ ticket })
}

export async function list(req, res) {
  const result = await listTickets(req.user, req.validatedQuery)
  res.status(200).json(result)
}

export async function getById(req, res) {
  const ticket = await getTicket(req.user, req.ticketId)
  res.status(200).json({ ticket })
}

export async function getAssignableUsers(req, res) {
  const users = await listAssignableUsers(req.user, req.ticketId)
  res.status(200).json({ users })
}

export async function assign(req, res) {
  const ticket = await assignTicket(
    req.user,
    req.ticketId,
    req.body.assigned_to,
  )
  res.status(200).json({ ticket })
}

export async function patch(req, res) {
  const ticket = await updateTicket(req.user, req.ticketId, req.body)
  res.status(200).json({ ticket })
}

export async function remove(req, res) {
  await deleteTicket(req.user, req.ticketId)
  res.status(204).end()
}
