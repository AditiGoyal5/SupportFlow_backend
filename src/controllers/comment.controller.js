import {
  createTicketComment,
  listTicketComments,
} from '../services/comment.service.js'
import { listTicketActivity } from '../services/activity.service.js'

export async function listComments(req, res) {
  const comments = await listTicketComments(req.user, req.ticketId)
  res.status(200).json({ comments })
}

export async function createComment(req, res) {
  const comment = await createTicketComment(
    req.user,
    req.ticketId,
    req.body.content,
  )
  res.status(201).json({ comment })
}

export async function listActivity(req, res) {
  const activities = await listTicketActivity(req.user, req.ticketId)
  res.status(200).json({ activities })
}
