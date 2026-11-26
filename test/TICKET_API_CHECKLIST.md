# Ticket API QA Checklist

The suite uses the existing Node.js `node:test` runner and the real Express app
with PostgreSQL. Run it from `server` with `npm test`. A disposable database
with the project migrations applied and valid `DATABASE_URL` and `JWT_SECRET`
settings are required. The tests create uniquely named users and tickets and
remove their fixtures afterward.

## User flows and authorization

| Test case | Expected result | Suite coverage | Current run result |
|---|---|---|---|
| Create a ticket | `201`; creator is the authenticated user; defaults are open/general/medium | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| List own tickets | `200`; only the user's tickets and pagination metadata are returned | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Read own ticket details | `200` with ticket details | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Edit an open owned ticket | `200`; editable details persist | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Delete an open owned ticket | `204`; subsequent read returns `404` | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Add and list comments on own ticket | `201` then `200`; author and timestamp are present; oldest comment first | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| View own ticket activity | `200`; chronological events include actor names and metadata | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Read another user's ticket | `404` to avoid disclosing record existence | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Edit another user's ticket | `404`; record remains unchanged | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Delete another user's ticket | `404`; record remains unchanged | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Change status or priority through user ticket PATCH | `400`; management fields are not changed | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Access admin endpoints as a user | `403`; missing credentials return `401` | `tickets.integration.test.js` | Not run: test DB configuration unavailable |

## Admin flows

| Test case | Expected result | Suite coverage | Current run result |
|---|---|---|---|
| List all tickets | `200`; creator name and email and pagination metadata are included | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Read any user's ticket | `200` | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Filter by status | `200`; only matching tickets are returned | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Filter by priority | `200`; only matching tickets are returned | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Search ticket title/description | `200`; matching result and creator details are returned | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Update status | `200`; only status changes; unchanged status does not duplicate activity | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Update priority | `200`; only priority changes; unchanged priority does not duplicate activity | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Comment on and view activity for any ticket | `201` comment; `200` activity with actor details | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| View dashboard stats | `200`; totals reconcile with status and priority counts | `tickets.integration.test.js` | Not run: test DB configuration unavailable |

## Validation and security

| Test case | Expected result | Suite coverage | Current run result |
|---|---|---|---|
| Empty/whitespace title | `400`; no ticket is created | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Empty/whitespace description | `400`; no ticket is created | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Invalid priority | `400`; no ticket is created | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Invalid status | `400`; status remains unchanged | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Invalid ticket UUID | `400` | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Empty comment | `400`; comment is not created | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Missing, malformed, or expired JWT on ticket API | `401` | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| SQL injection string in admin search | `200`; search is treated as data and does not expose marker tickets | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| IDOR/access control across ticket, comment, and activity APIs | Non-owner gets `404`; user gets `403` on admin APIs | `tickets.integration.test.js` | Not run: test DB configuration unavailable |
| Role escalation during registration | Registration with `role: admin` is rejected; normal registration yields role `user` | `auth.integration.test.js` | Not run: test DB configuration unavailable |
| Safe authentication response | Password hash is omitted from registration, login, and `/me` responses | `auth.integration.test.js` | Not run: test DB configuration unavailable |

## Execution record

The current environment has no server `.env`, `DATABASE_URL`, or `JWT_SECRET`.
Consequently, database-backed cases cannot execute here; their expected results
are specified above, but they must not be reported as passed. Configure a
disposable test database and valid JWT secret, then run `npm test` from the
`server` directory to record actual outcomes.

### Current attempt

- **Per-case actual result:** No requests ran; all cases above are **BLOCKED**.
- **Test command:** `npm test` exited with code `1` before test execution. Both
  integration test files failed during module loading because `DATABASE_URL`
  and `JWT_SECRET` are unset.
- **Syntax/whitespace checks:** `node --check` passed for both integration test
  files; `git diff --check` passed.
- **Environment:** Node.js is available. Docker CLI is installed but its daemon
  is unavailable, and `psql` is not installed. This is an API-only project, so
  browser tests are not applicable.
