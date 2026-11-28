# Ordered roadmap plan

Scope contract: [docs/roadmap-spec.md](../docs/roadmap-spec.md).
Ordering rule: dependency-safe slices that avoid breaking existing routes or needing
risky schema rewrites first; larger competitive systems after their primitives exist.

| Slice | Deliverable | Touches | Done when |
| --- | --- | --- | --- |
| 0 ✅ | Spec and task plan | `docs/roadmap-spec.md`, `tasks/roadmap-plan.md` | Documented and committed in `4fcff96` |
| 1 ✅ | Personal Arena replay | `backend/duel.js`, `backend/tests/duel.test.js`, `frontend-react/src/services/api.js`, `frontend-react/src/components/duel/DuelStats.js`, new replay component, translations, docs | Participant-only replay works for finished code/quiz/maze matches; hidden data stays server-side; committed in `a92ee1e` and `513fdd8` |
| 2 ✅ | Cosmetic unlocks | `backend/database.js`, `backend/duel.js`, tests, Arena profile/header, translations, docs | Purchase/equip are atomic, idempotent and affordable; UI reflects equipped item |
| 3 ✅ | Daily challenges | `backend/duel.js`, tests, Arena UI, translations, docs | One seeded challenge per UTC date with one capped reward per child per day |
| 4 | Arena AI practice | `backend/duel.js` or small adapter route, tests, Arena UI, translations, docs | Existing AI generator/adaptive/explain/insights reused with offline fallback |
| 5 | Team battles | `backend/database.js` additive schema, `backend/duel.js`, tests, Arena UI, docs | 2v2 friend battles use accepted friends and combined team scoring |
| 6 | Tournaments | `backend/database.js`, `backend/duel.js`, tests, Arena UI, badge `110`, docs | 8-player bracket completes and awards the tournament badge once |
| 7 | Missions | `backend/database.js`, `backend/duel.js` or small router, tests, Arena/profile UI, docs | Daily/weekly goals claim once using existing events |
| 8 | Classroom competitions | `backend/database.js`, `backend/server.js` teacher router, tests, teacher UI, docs | Teachers run time-boxed contests scoped to their active classes |
| 9 | Seasonal leagues and school championships | `backend/database.js`, league/championship routes, tests, leaderboard UI, docs | Time-windowed standings and opt-in teacher-managed school labels work |
| 10 | Community challenge creation with moderation | `backend/database.js`, `backend/ai/safety.js` reuse, moderator routes, tests, child submit + adult review UI, docs | Proposed challenges pass moderation and are approved before practice use |

## Execution rules

- One slice at a time: failing test → implementation → verification → commit.
- Keep UI additions inside `/arena` and existing dashboards unless a new top-level route
  is explicitly required. Update both desktop and mobile navigation if it is.
- Add every UI string to `en` and `sw`; update `docs/coding-arena.md` when Arena APIs or
  data tables change.
- Avoid changing existing `duel_matches` constraints unless a slice cannot be delivered
  without it; include an explicit migration when unavoidable.
- Do not claim a slice complete with only static checks. Run `npm.cmd test`, the
  frontend build, and a browser smoke check where the slice has UI.
