import {
  createUser,
  deleteUser,
  listUsers,
  updateUserRole,
} from '../services/user.service.js'

export async function getUsers(_req, res) {
  const users = await listUsers()
  res.status(200).json({ users })
}

export async function postUser(req, res) {
  const user = await createUser(req.body)
  res.status(201).json({ user })
}

export async function patchUserRole(req, res) {
  const user = await updateUserRole(req.userId, req.body.role, req.user.id)
  res.status(200).json({ user })
}

export async function removeUser(req, res) {
  await deleteUser(req.userId, req.user.id)
  res.status(204).send()
}
