# Coding Arena

The Coding Arena is the child-only, server-authoritative coding duel feature at `/arena`.
It is separate from the older multiple-choice social duel under `/api/social/duels`.

## Play flow

1. A child picks one of four modes and a difficulty, then queues for a quick 1v1 duel.
2. The server matches two children by mode, difficulty and Elo-style rating.
3. Both players receive the same challenge. Hidden tests, answer keys, timers and
   scoring stay on the server.
4. Each player submits code or quiz answers. The server runs code through the
   existing `runJavaScript` worker sandbox, scores it, and finalizes the match once
   both players have submitted, one player forfeits, or time expires.
5. XP, coins, gems, rating and badges are written once per player per match.

Private friend duels follow the same flow. The inviter picks an accepted friend in
the Arena, the invitee sees it in their Arena inbox, and accepting starts the clock
for both players. Declining or ignoring an invite pays nobody. Winning a friend duel
unlocks the `Team Player` badge. The AI-referee badge is still shown as "Coming soon";
the tournament badge is earned by winning a bracket.

Personal replay is available to each participant after a duel finishes. It returns
the public challenge and only that child's own attempts. Hidden tests, answer keys,
result nonces, opponent submissions and raw sandbox output stay server-side.

Team battles are 2v2 friend matches. The creator picks one teammate and two
opponents from accepted friends; all four must accept before the shared challenge
starts. Each child's best score is added to their team total, and the higher total
wins. During play the browser sees only its own score, the team letters and who has
submitted; combined totals, opponent scores and code stay on the server until the
match finishes. Team wins use the existing payout guard and `Team Player` badge.

Tournaments are eight-child single-elimination brackets started from the Arena. A
child creates or joins an open tournament; the eighth entrant starts four round-one
duels. Each round uses a normal server-authoritative duel, advancement is recorded
once inside the payout transaction, and only the winner of the final earns the
`Tournament Champion` badge. Bracket state is visible only to entrants; other
children cannot join a bracket match or read the bracket.

The daily challenge is one deterministic Code Race puzzle per UTC date. A child plays
it solo with the normal three-attempt sandbox and can claim one capped reward per day;
the server records the best score and ignores any client-supplied timer or score.

Missions are server-defined daily and weekly goals shown on the Arena tab. Progress is
counted from the child's existing lesson progress, finished Arena duels and saved code;
the browser never sends progress or XP. Each goal pays once per UTC day or Monday-based
UTC week, and the reward and user XP are written in one transaction.

The Arena's AI practice card reuses the existing AI Coach endpoints rather than a
second generator: a fresh adaptive question comes from `/api/ai/next`, the Explain
button calls `/api/ai/explain`, and Coach insights appear on the profile tab via
`/api/ai/insights/learner/:id`. The AI engine keeps its offline fallback, so the card
works without an AI provider key. Answer keys stay in the AI service and are never
rendered in the Arena.

A fixed catalogue of cosmetic looks can be bought with duel coins or gems from the
Arena profile. Cosmetics are display-only: they never affect challenges, grading,
ratings or rewards. A child owns each item once and equips at most one look, which is
shown in the profile and match header.

Modes:

| Mode | What the child does |
| --- | --- |
| Code Race | Implements a function that passes visible and hidden tests. |
| Bug Busters | Repairs a broken program. |
| Code Maze | Moves a robot through a grid with `forward`, `left` and `right`. |
| Code Quiz | Answers five multiple-choice questions; answers are never sent to the browser. |

## API

All routes are mounted under `/api/duels` and require the existing child JWT.
Adult and guest accounts receive `403` / `401`. Errors use
`{ "error": string, "code"?: string }`.

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/modes` | Modes, difficulties, ranks and badge metadata. |
| `POST` | `/team` | Create a 2v2 battle with one teammate and two friend opponents. |
| `GET` | `/tournaments` | Open and active tournaments with entrant counts. |
| `POST` | `/tournaments` | Create an open eight-player tournament. |
| `POST` | `/tournaments/:id/enter` | Join an open tournament; the eighth child starts the bracket. |
| `GET` | `/tournaments/:id` | Entrant-only bracket, players and winner. |
| `GET` | `/daily` | Today's public challenge, played flag and best score. |
| `POST` | `/daily/start` | Create or reuse today's solo match; once per UTC day. |
| `POST` | `/queue` | Join or create a quick match. `201`-style creation is returned as `202`; joining an active match returns `200`. |
| `GET` | `/history` | Last 30 matches for the signed-in child. |
| `GET` | `/leaderboard?period=all\|week\|month` | Rating or duel-XP leaderboard. |
| `GET` | `/profile` | Rating, record, rank, equipped look and arena badges. |

Missions use the same child JWT under `/api/missions`: `GET /` returns the current UTC
period keys, goal definitions, derived progress and claim state; `POST /:id/claim`
awards XP once for that goal and period (`409 mission_locked` before the target,
`409 mission_claimed` on replay). Guests get `401` and adults get `403`.

The child-only `GET /api/leagues/current` returns the current UTC month's Arena
standings from existing duel payouts, with display-only promotion tiers. It never
writes ratings or badges.

Community challenges use `/api/community-challenges`. Children submit proposals,
related teachers/parents moderate them, and approved prompts are practice-only;
ranked duels keep their own server-side bank. See [community-challenges.md](community-challenges.md).

| `GET` | `/cosmetics` | Catalogue, owned items, equipped item and coin/gem balance. |
| `POST` | `/cosmetics/:id/buy` | Buy a cosmetic once; charges the chosen currency in a transaction. |
| `POST` | `/cosmetics/:id/equip` | Equip an owned cosmetic; replaces the previous look. |
| `POST` | `/invites` | Invite an accepted friend to a private duel. |
| `GET` | `/invites` | Pending invitations for the signed-in child. |
| `POST` | `/:id/accept` | Accept a private duel invitation. |
| `POST` | `/:id/decline` | Decline a private duel invitation. |
| `GET` | `/:id` | Current server-authoritative match view. |
| `GET` | `/:id/challenge` | Public challenge after the match is active. |
| `GET` | `/:id/replay` | Personal replay after the match finishes. |
| `POST` | `/:id/heartbeat` | Marks the child as connected. |
| `POST` | `/:id/submit` | Submits code or quiz answers. |
| `POST` | `/:id/leave` | Withdraws or forfeits. |
| `GET` | `/:id/events` | Server-sent events; authentication uses the HttpOnly cookie. |

The browser uses short polling as a fallback when SSE is blocked by a proxy.

## Data model

Created in `backend/database.js`:

| Table | Purpose |
| --- | --- |
| `duel_matches` | Mode, difficulty, format, status, challenge JSON, timestamps, winner. |
| `duel_participants` | Per-player submission state, score, breakdown, connection and reward flag. |
| `duel_submissions` | Individual attempts; `UNIQUE(match_id, user_id, attempt)`. |
| `duel_ratings` | Rating, record, coins and gems per child. |
| `duel_payouts` | One row per player per match; `PRIMARY KEY(match_id, user_id)` prevents duplicate rewards. |
| `duel_user_cosmetics` | One row per owned cosmetic; `PRIMARY KEY(user_id, item_id)` prevents duplicate purchases. |
| `duel_cosmetic_equipped` | One row per child; `user_id` is the primary key so only one look is equipped. |
| `duel_daily_plays` | One solo match and best score per `(user_id, day)`. |
| `duel_daily_rewards` | One capped XP/coin/gem payout per `(user_id, day)`. |
| `duel_team_members` | One row per 2v2 participant; `team` is `a` or `b`, keyed by `(match_id, user_id)`. |
| `duel_tournaments` | One bracket with mode, difficulty, status, winner and timestamps. |
| `duel_tournament_players` | Entrants and seed order; `PRIMARY KEY(tournament_id, user_id)` prevents double entry. |
| `duel_tournament_matches` | Seven bracket slots; each round/slot is keyed once and stores the created duel and winner. |
| `mission_claims` | One auditable claim per `(user_id, mission_id, period)` with XP and progress at claim time. |

Private friend duels use the existing `friend` format and `waiting` status: the
invitee is added with `ready_at = NULL` until they accept. Quick matchmaking only
selects `format = 'quick'` matches. Team battles also use `format = 'friend'`;
`duel_team_members` distinguishes them without changing the existing `CHECK`
constraint, and the match stays `waiting` until all four participants accept.

## Scoring and rewards

For code tasks, the server appends a nonce-tagged harness to the learner's code and
runs it with a 2-second worker-thread sandbox timeout. Visible and hidden test
results are combined as:

```text
correctness = round(passed_visible / total_visible * correctness_weight)
hidden      = round(passed_hidden / total_hidden * 15)
speed       = max(0, round(10 - 10 * min(elapsed, limit) / limit))
attempts    = max(0, 5 - 2 * (attempt - 1))
total       = min(100, correctness + hidden + speed + attempts)
```

`correctness_weight` is 70 for code modes and 85 for quiz and maze modes. Quiz
answers and all hidden tests are kept server-side.

A winner is decided by score, forfeit or timeout. Winner and loser payouts are:

```text
xp    = round(score / 10) + (won ? 20 : 0)
coins = round(score / 20) + (won ? 10 : 0)
gems  = won ? 5 : 1
rating delta = round(32 * (actual - 1 / (1 + 10 ^ ((opponentRating - rating) / 400))))
```

`actual` is 1 for a win, 0.5 for a tie and 0 for a loss. `duel_payouts` and the
user/rating updates are applied in one `BEGIN IMMEDIATE` transaction.

## Security and privacy

- Child JWTs are kept in an HttpOnly, SameSite=Strict cookie; child-only middleware
  guards every arena route and cross-origin writes require an approved `Origin`.
- Private duels require an accepted friendship from `social.js`; this also respects
  the parent-controlled `friends_enabled` setting on both accounts.
- A child can enter only one open or active tournament, cannot enter twice and cannot
  read a bracket or join a bracket duel without an entry row.
- Only display names or usernames are exposed to opponents. No email, phone, age or
  free-text chat is part of the arena.
- SQL parameters are used for all values. Code execution stays in the existing
  sandbox worker, with code length, output and runtime limits.
- SSE is read with `fetch()` and the auth cookie; credentials are never placed in a URL.

## Multi-instance behaviour

Match state, SSE events and rate-limit counters all live in SQLite, so backend
instances pointing at the same database file share matchmaking, event delivery and
throttling. Duplicate sweeper runs are safe because finalization is guarded by
status checks and the `duel_payouts` primary key. SQLite on a shared network
filesystem is not a safe multi-writer store; horizontal scaling across hosts still
requires a database service designed for concurrent writers.

## Verification

From `backend/`:

```powershell
npm.cmd test                 # all suites, including tests/duel.test.js
node --test tests/duel.test.js
```

From `frontend-react/`:

```powershell
npm.cmd run build
```

Backend: 86 tests pass, including arena tests for quick and private friend matches,
hidden tests, all four modes, quiz answer secrecy, duplicate queue, forfeit,
invitation authorization, Team Player, rewards, history, leaderboards, SSE events,
participant-only replay, cosmetic purchase/equip guards, deterministic daily play,
AI practice answer-key secrecy, 2v2 friend-team authorization, eight-player bracket
advancement, once-per-period mission claims, class-scoped competition standings,
read-only seasonal leagues, teacher-managed school championships and moderated
community challenge proposals.

Browser smoke tests covered:

- Phase 1: two children queued, edited and ran code, submitted both answers, and saw
  the result, XP/rating/history updates with a clean console.
- Private friend duels: an inviter sent an invite from the Arena, the invitee accepted
  it from their Arena inbox, the inviter saw the active challenge, both submitted,
  the winner saw rewards, `Team Player` showed as unlocked, and Rematch created a
  new friend invite with the same opponent. The console stayed clean.
- Replay and cosmetics: a finished duel opened a read-only replay with only the
  player's own code; shop purchases and equipping succeeded in English and Kiswahili,
  and the equipped look appeared in the profile. The console stayed clean.
- Daily challenge: a child opened the card, started the solo puzzle, submitted the
  correct code, then saw a best score, "Played today" and today's replay in both locales.
  The console stayed clean.
- AI practice: a child loaded a fresh adaptive question, opened the explanation and
  saw Coach insights on the profile tab with no answer key in the browser, clean
  console and only the expected `/api/ai/*` requests.
- Team battles: four children accepted a 2v2 invite; the waiting screen showed all
  four players, the active view showed only team letters and submission counts, and
  the result screen showed the winning team total and rewards. The console stayed clean.
- Tournaments: a child started a bracket from the Arena, seven others joined, an outsider
  was denied bracket access, the bracket showed all four round-one pairs, and "Open my
  match" loaded the active duel. The console stayed clean.
- Missions: the Arena card listed five goals with disabled claim buttons at 0 progress;
  after a lesson was completed, the daily lesson claim enabled, awarded 20 XP and changed
  to "Claimed" with no console errors.
- Leagues and school championships: the Arena card showed the current month's standings
  and tier; a teacher saved a school label, created a championship for an active class,
  and opened its standings. The console stayed clean.
- Community challenges: a child proposed a practice puzzle from the Arena, the linked
  teacher approved it in the Community review tab, and the child then saw it under
  Approved practice with no moderator details. The console stayed clean.
