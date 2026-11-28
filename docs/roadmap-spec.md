# Product roadmap specification

This document defines the remaining work for the phases listed by the product owner.
It is the scope contract: each roadmap item is implemented as a secure MVP that reuses
the existing app before any new system or dependency is introduced.

## Constraints

- Keep `main` deployable; use atomic commits and do not push without approval.
- SQLite stays authoritative. Additive `CREATE TABLE IF NOT EXISTS` schema changes are
  safe; changing existing `CHECK` constraints needs an explicit migration.
- Reuse the current auth cookie, child-only guards, CSRF `Origin` check, rate limits,
  sandbox worker, social relationships, badge engine, AI learning engine and Arena UI.
- No new dependencies.
- Competitive child features remain child-only. Adult/teacher/parent controls stay
  behind the existing relationship and permission helpers.
- Hidden tests, answer keys, timers and scores remain server-authoritative.
- Every new route validates input on the server and has negative tests for
  unauthorized, malformed and replayed requests.

## Phase 2 — competitive features

### Friend challenges

Status: done in the Coding Arena. Private friend duels support invite, accept,
decline, rematch, friend-only authorization and quick-match isolation.

### Team battles

MVP: a 2v2 friend battle with one shared challenge. Teammates are chosen from
accepted friends; the winning side is the side with the higher combined best score.
Participants see their own score and the combined team score only after the match.
Rewards use the existing payout guard and badge rules.

Acceptance criteria:

- Only accepted friends can be selected; both accounts must allow friends.
- A child cannot join two live battles.
- Team identity is stored per participant, and finalization handles four players.
- The browser never receives hidden tests, answer keys or opponent code.

### Tournaments

MVP: single-elimination brackets of eight children, started from the Arena, with
quick-match style pairings generated server-side. Each round creates a normal
server-authoritative duel. The winner of the final unlocks badge `110`.

Acceptance criteria:

- Entry, bracket state and match results are persisted in SQLite.
- A child cannot enter twice or join a bracket match they are not in.
- Bracket advancement happens once, inside a transaction.
- Badge `110` is no longer advertised as “Coming soon” once playable.

### Daily challenges

MVP: one deterministic challenge per UTC date, generated from the existing challenge
bank. A child plays it as a solo timed Arena match and can earn a best score once per
day. Rewards are capped and idempotent per `(user_id, day)`.

Acceptance criteria:

- The same date always produces the same public challenge.
- Client-submitted scores, timers and completion flags are ignored.
- Rewards cannot be claimed twice for the same day.

### Achievement badges

Status: done for the base app and Arena. New features reuse the existing badge table
and award helper; no parallel badge system is added.

### Cosmetic unlocks

MVP: a fixed catalogue of non-functional Arena cosmetics purchasable with duel coins
or gems, with one cosmetic equipped at a time. Cosmetics never change gameplay.

Acceptance criteria:

- Purchase and equip are atomic and idempotent.
- A child cannot equip an item they do not own or spend currency they do not have.
- The equipped cosmetic appears in the Arena profile and match header.

### Replay mode

MVP: personal replay of finished matches. A participant can review the public
challenge, their own submitted code or answers, and their own attempt scores.

Acceptance criteria:

- Only match participants can replay a match.
- Neither opponent submissions nor hidden tests, answer keys, nonces, raw stdout or
  raw error messages are exposed.
- Replay is read-only and works for code, quiz and maze matches.

## Phase 3 — AI features

The AI Coach already provides challenge generation, adaptive difficulty, code
explanations and personalised learning analytics through `/api/ai`. Those features are
not rebuilt. The remaining work is Arena integration:

- Use the existing AI challenge generation and learner model for an Arena practice
  mode where a child chooses AI practice instead of a head-to-head duel.
- Use the existing explain/review-code endpoints for optional Arena hints.
- Show the existing learner insights in the Arena profile through the same API used by
  parent and teacher dashboards.

Acceptance criteria:

- AI provider failure falls back to the existing offline bank; it never blocks play.
- AI output passes the existing safety checker and is never trusted as scoring data.
- Child privacy and adult permission rules are unchanged.

## Phase 4 — expansion

### Missions

MVP: server-defined daily/weekly goals based on events the app already records, with
claimable XP rewards guarded by one claim per user per mission period.

### Classroom competitions

MVP: a teacher creates a time-boxed competition for students in their active classes.
Standings use existing progress and Arena data. Teachers see only their own students.

### School championships

MVP: an opt-in championship for one or more named classes controlled by a teacher.
Because the current schema has no school entity, school identity starts as a verified
teacher-managed label rather than a new account field.

### Seasonal leagues

MVP: time-windowed leaderboards and promotion tiers over existing Arena data. Leagues
do not alter permanent ratings or badges.

### Community challenge creation with moderation

MVP: children propose code challenges; the existing `/api/ai/moderate` gate screens
text before publication, and a teacher/parent moderator queue approves or rejects.
Approved challenges can be used in practice, not in ranked Arena duels.

Acceptance criteria for Phase 4:

- Role and relationship checks are enforced server-side for every administrative route.
- No free-text chat, email, phone or other personal data is exposed in public standings.
- Every reward, publication and moderation decision is idempotent and auditable.

## Definition of done for every slice

1. Failing tests are added before behavior changes.
2. Backend tests, frontend build and relevant verify scripts pass.
3. Public API shapes and user-facing behaviour are documented.
4. Translation keys are added to both `en` and `sw` when UI text is added.
5. Runtime/browser smoke check covers the happy path and key error states where practical.
6. Changes are committed atomically on `main` without pushing.
