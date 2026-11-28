# Classroom competitions

Teachers can run short, time-boxed contests for the classes they already manage.
The feature reuses `teacher_student_relationships` as the roster and derives
standings from learning events; it does not create accounts, chat or new rewards.

## API

Teacher JWT required on every route. Children and guests receive `403` / `401`.

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/teacher/competitions` | Teacher's contests, newest first (max 50). |
| `POST` | `/api/teacher/competitions` | Create `{ title, className, startsAt, endsAt }`; `201`, or `409` on replay. |
| `GET` | `/api/teacher/competitions/:id/standings` | Read-only standings for a contest the teacher owns. |

`className` must match an active class relationship for that teacher. Dates are
ISO timestamps, the window runs forwards and lasts at most 30 days. Errors use
`{ "error": string, "code"?: string }`; a contest owned by another teacher is
reported as `404` so its existence is not disclosed.

## Standings

Only active child students in the contest's class are included. Each row contains
`studentId`, `displayName`, `xp` and `duels` — no email, phone or free-text field.
XP is the sum, within the contest window, of Arena duel payouts, quiz XP, unlocked
badge rewards and claimed mission XP. Duels count finished Arena matches. Events
outside the window and students in other classes or other teachers' rosters never
contribute.

## Data model

`class_competitions` in `backend/database.js` stores the teacher, title, class label,
UTC window and creation time. `UNIQUE(teacher_id, title, class_name, starts_at)` makes
creation idempotent. No per-student entry table is needed because the active class
relationship is the source of truth.

## Verification

Run `node --test tests/competitions.test.js` and `npm.cmd test` from `backend/`, and
`npm.cmd run build` from `frontend-react/`. The suite checks role isolation, class
and date validation, replay rejection, cross-teacher access, window filtering and
the absence of contact details in standings. A browser smoke check created a contest
from the teacher dashboard and opened its standings with a clean console.
