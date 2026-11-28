# Seasonal leagues and school championships

Both features are read-only leaderboards over events the app already records. They
add no rating writes, badges, chat or personal contact fields.

## Seasonal league

`GET /api/leagues/current` requires the child JWT; guests receive `401` and adults
receive `403`. It returns the current UTC month key, its UTC window and up to 50
children ranked by Arena XP from `duel_payouts` in that window. Each row has a
display name, XP, wins and a display-only tier (`Champion`, `Challenger`, `Rising`).
Reading a league never changes `duel_ratings`, badges or XP balances.

## School championships

School identity is an opt-in label owned by a teacher account, not a new school
entity or account field.

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/teacher/school` | Read the teacher's label (`null` until opted in). |
| `PUT` | `/api/teacher/school` | Save a label of 2–60 characters. |
| `GET` | `/api/teacher/championships` | Teacher's contests, newest first. |
| `POST` | `/api/teacher/championships` | Create `{ title, classNames, startsAt, endsAt }` once a label exists. |
| `GET` | `/api/teacher/championships/:id/standings` | Read standings for a contest the teacher owns. |

Every route requires the teacher JWT. `classNames` must be one to ten classes with
an active relationship for that teacher; the window must run forwards and last at
most 30 days. Replaying a creation returns `409`. Another teacher's contest is
reported as `404`, so its existence is not disclosed. Standings include only active
children in the named classes and show `studentId`, `displayName`, `xp` and `duels`
from quiz, badge, mission and Arena events inside the window.

## Data model

`teacher_schools` stores one opted-in label per teacher. `school_championships`
stores the owner, title, class-name list, UTC window and creation time;
`UNIQUE(teacher_id, title, starts_at)` makes creation idempotent. Existing
`teacher_student_relationships` remains the roster source of truth.

## Verification

Run `node --test tests/leagues.test.js` and `npm.cmd test` from `backend/`, and
`npm.cmd run build` from `frontend-react/`. The suite covers role isolation,
label validation, class and date validation, replay rejection, cross-teacher access,
window filtering, no contact details in standings, and no rating or badge writes
from reading a league.
