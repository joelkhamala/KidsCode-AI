# Community challenges

Children may propose practice puzzles. A teacher or parent responsible for that child
reviews the proposal once; only approved prompts reach the practice list. Ranked Arena
matches keep their own server-side challenge bank and never use community content.

## Routes

`GET /api/community-challenges/mine` and `POST /api/community-challenges` require the
child JWT. `GET /api/community-challenges/approved` is child-only. Guests get `401`,
and adults get `403`. Moderation routes require a teacher or parent JWT:

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/community-challenges/moderation` | Pending proposals from children in the adult's care. |
| `POST` | `/api/community-challenges/moderation/:id/decision` | Decide `{ decision: 'approve' \| 'reject', note? }`. |

An unrelated adult gets `404` for another child's proposal, so its existence is not
disclosed. Decisions cannot be replayed (`409`). Moderator notes pass the same safety
gate as proposals.

## Moderation and privacy

Proposals are screened with the shared `ai/safety.js` gate before storage: `redactPII`
removes e-mails, phone numbers and long ID-like numbers, and `checkText` flags unsafe
or bullying text. A blocked proposal is stored with `status='blocked'` and safety
reasons, never raw PII, so the child sees why it failed and an adult can audit it.
Approved items expose only `id`, `title`, `prompt`, `starterCode`, `language`,
`difficulty` and approval time; author, moderator, notes and contact details are never
returned. A duplicate proposal from the same child is rejected with `409`.

## Data model

One additive table, `community_challenges`, holds the author, screened text, a SHA-256
fingerprint, status, safety reasons, moderator and timestamps. `UNIQUE(author_id,
fingerprint)` makes resubmission idempotent. Existing `teacher_student_relationships`
and `parent_child_relationships` define who may moderate.

## Verification

Run `node --test tests/community-challenges.test.js` and `npm.cmd test` from `backend/`,
and `npm.cmd run build` from `frontend-react/`. The suite covers role isolation,
screening and PII redaction, scoping, decision allowlists, replay rejection,
publication filtering and moderator-detail secrecy.
