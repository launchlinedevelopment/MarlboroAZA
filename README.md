# Marlboro AZA 2338 · Boardroom

A responsive, invite-only board workspace using the supplied chapter logo. Built for Vercel, with persistent PostgreSQL storage on Neon and server-enforced permissions.

## Features

- Dashboard: open tasks, overdue check-ins, upcoming events and progress by position.
- Shared to-dos grouped by position, with ownership, due dates, priorities, notes and four progress states. Everyone signed in can see every list; members edit their own position’s tasks. Admins manage and reassign any task.
- Monthly calendar for board meetings, chapter meetings and chapter events; RSVPs and calendar downloads with a 30-minute reminder.
- Meeting agendas, minutes, decisions and admin-recorded attendance.
- Pinned announcements, a board directory and an admin activity log.
- Seven assignable slots: S’gan, Moreh, Schli, Mazkir, Gizbor, Mek and Achim.
- Fixed admins: Seth Borenstein (Godol), Noah Alter (CCAZA S’gan / Focus Chapter), Ethan Katz (CCAZA Godol). Other positions cannot be promoted to admin in the app.

Shared board information is visible to authenticated board members, not anonymous visitors. Account emails and database credentials are private configuration and are intentionally absent from public source.

## Vercel deployment

The project imports `launchlinedevelopment/MarlboroAZA` from GitHub. Sign in to Vercel with the GitHub account that owns the repository.

1. Import the repository, use Framework Preset **Other**, Node.js **24.x**, repository root as Root Directory, `npm ci` as Install Command, no Build Command, and `public` as Output Directory. `vercel.json` defines the API function and routes.
2. Add these **private Production environment variables**:

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL` | Pooled Neon PostgreSQL connection for the restricted application role |
   | `NOAH_EMAIL` | Noah’s owner-confirmed account email |
   | `ETHAN_EMAIL` | Ethan’s owner-confirmed account email |
   | `SETH_EMAIL` | Seth’s owner-confirmed account email |
   | `APP_ORIGIN` | Exact production origin, e.g. your real `https://…vercel.app` URL, with no trailing slash |

   Before `APP_ORIGIN` is explicitly set, the function uses Vercel’s `VERCEL_PROJECT_PRODUCTION_URL`, then `VERCEL_URL`. It never derives trusted origins from arbitrary request headers. When adding a custom domain, change `APP_ORIGIN` to that exact HTTPS origin and redeploy.
3. Initialize the database using the checked-in `schema.sql` as the database owner. Alternatively, run `npm run migrate` locally with `MIGRATION_DATABASE_URL` set to a private direct owner connection. The deployed application role only needs reads, writes and sequence usage on the board database. Do not give it administrative access to other apps’ databases.
4. Deploy the production branch. Check `/api/health`, then confirm anonymous access to `/api/board` returns 401. Activate the first admin using a private invitation, then invite the rest of the board through Admin center.
5. Keep production credentials out of Preview environments. Use a separate database or Neon branch and separate test identities for previews. A preview without a configured database returns an unavailable message rather than falling back to a disposable filesystem.

Vercel hosts the interface and API. Neon stores accounts, invitations, sessions, board content, attendance and audit history. Database records survive serverless restarts and redeploys. The app never stores production state in Vercel’s filesystem.

### Current resource layout

The board has a dedicated `marlboroaza` database on the `marlboro-aza` branch of the existing Vercel-managed Neon project. The application connects with the restricted `marlboro_board_app` role. A separate `marlboroaza_qa` database holds disposable integration-test data. Keep these resources separate from the parent branch and other apps; never reset or delete the board branch as routine cleanup.

## First activation and account recovery

No user has a default password. Invitations work once and expire after 24 hours. Each person chooses a password of at least 12 characters.

An operator can create a first-admin or recovery link using the same private `DATABASE_URL`, admin emails, and real `APP_ORIGIN` as the deployment:

```sh
npm ci
npm run invite -- noah
# Other named admin IDs: ethan, godol
```

The CLI prints a **private setup link**, not an email. Share each link directly with its named recipient. Never post it in GitHub, build logs or a public issue. Board admins can generate links for the remaining accounts in Admin center and assign TBD positions. Reissuing an invitation invalidates earlier links. Resetting a password through a redeemed invitation revokes all sessions for that account.

Reassigning a position to a different email immediately revokes the former person’s sessions and password. The new assignee inherits that position’s tasks and meeting history. Named admin identities cannot be reassigned through the app. A genuine admin email correction requires a deliberate operator change in both private configuration and the deployed identity record.

## Local development

Use Node.js 24 (the local SQLite adapter also works on Node 22.13 or newer). No frontend build is needed.

```sh
npm ci
cp .env.example .env
# Fill private admin emails. Leave DATABASE_URL empty for local SQLite.
npm test
npm start
```

Open http://localhost:3000. Development uses a local SQLite database in ignored `data/` when `DATABASE_URL` is empty. With `DATABASE_URL` set, it uses PostgreSQL. `npm start`, `npm run dev`, `npm run invite` and `npm run migrate` load the private `.env` file. Set `APP_ORIGIN` and `PORT` consistently if changing the local address.

Never point tests at the production database. The optional real PostgreSQL test reads private `.env.qa`, requires `TEST_DATABASE_URL` to select **exactly `marlboroaza_qa`**, and clears only that database’s test tables:

```sh
npm run test:postgres
```

## Security and permission model

- Ownership and admin checks run on the server. Board members cannot use direct API requests to change other positions’ tasks, invitations, meetings, announcements or attendance.
- Salted scrypt password hashes; 256-bit random session and invitation tokens stored only as SHA-256 digests.
- HttpOnly, SameSite=Strict session cookies, Secure in production; 12-hour sessions and 24-hour one-time invitations.
- Exact-origin checks and CSRF tokens for authenticated writes. Database-backed login/activation throttling works across instances. Direct-connection IP buckets are conservative and may be shared behind a reverse proxy; email-specific limits also apply.
- PostgreSQL transactions make invitation redemption single-use even across simultaneous function instances. Row-version checks reject stale edits with a conflict message.
- TLS certificate verification for remote database connections, parameterized SQL, restricted application database role, bounded request bodies, static-file allowlist and escaped UI content.
- Content security policy, no inline scripts, no external fonts, no public signup, admin-only first-party usage reports and no default credentials.
- Admin email addresses are loaded from private environment variables and bound to the corresponding named identities. They do not appear in frontend source.

## Reminders and collaboration

The dashboard flags overdue tasks. Board data refreshes every 30 seconds while the page is visible and no dialog is open; Refresh is available at any time. Calendar downloads include 1-day, 1-hour and 15-minute alerts, handled by the person’s calendar app after import. Reimport an updated event to update its calendar copy. The Reminders page shows board/chapter meetings starting within 24 hours, excluding meetings you RSVP “Unavailable” to. Optional browser notifications work while the page is open and are deduplicated per meeting/time window on that browser; enable them from Reminders. Calendar files provide offline alerts after import. Automatic email, SMS and background push are not configured.

## Tests and operations

`npm test` runs twelve isolated tests covering login, CSRF/origin protection, invite expiry/replay, fixed admins, task visibility/ownership, reassignment, conflicts, agendas/minutes, RSVP isolation, admin-only attendance, announcements, password-reset revocation, throttling and local persistence. `npm run test:postgres` additionally verifies the real PostgreSQL adapter, atomic redemption, conflicting edits and cross-instance sessions. No test activates real board accounts.

Back up production through Neon snapshots/point-in-time recovery within the account’s retention limits, or use `pg_dump` with a protected direct owner connection. Restrict and encrypt backups: they contain account hashes, sessions and board information. Test restores on a separate branch. Revoke restored sessions and invitations before making a restored database available. Vercel rollback changes code, not database state; back up before any schema changes.

Source: `public/` (UI), `server.mjs` (API), `db.mjs` (identity helpers/local adapter), `postgres.mjs` (production adapter), `schema.sql` (migration), `api/index.js` (Vercel entry), `invite.mjs` (operator invitations), `test/` (verification).

## Chapter game and task stealing

The whole signed-in board sees an accountability wall on Overview and Board to-dos: `SHAME SHAME SHAME [Name] didnt complete [Task]`. Only unfinished tasks past their due date appear. Callouts disappear on completion. Due dates use America/New_York midnight, regardless of a member’s travel timezone.

The Leaderboard awards 10 XP for completing a task, +5 for an on-time completion when a due date exists, and +5 for finishing a task you stole while it was overdue. Each 50 XP advances a level. Credit goes to the task owner, including when an admin marks it done. Existing completed tasks receive a baseline 10 XP; their on-time status is not guessed. Scores follow board positions, just like existing ownership and attendance.

Any signed-in member can steal another position’s unfinished task through the confirmation dialog. The task’s title, deadline, status and notes stay intact; ownership changes immediately, the previous owner loses edit permission, and the board sees its new owner and steal history. Completed tasks and your own tasks cannot be stolen. Concurrent steals are protected by row versions, so only one claimant wins.

Stealing alone awards no XP. Rewards and ownership history are generated by the server; clients cannot submit their own point totals. Editing a completed task does not award it again. Reopening removes the reward from standings, and recompleting adds only one active reward. Admin deletion also removes a task’s score.

Tests cover deadline boundaries, reminder windows and RSVP exclusions, reward forgery, ownership transfer and stale writes, legacy scores, reopening, and simultaneous steals across PostgreSQL-backed instances. No schema migration is needed: new metadata is saved with the existing task records.

## Website usage

Admin center shows Monday–Sunday login counts, estimated active time per board member, last seen, and the latest 100 visits. Only admins can GET /api/usage; pulse writes use the authenticated identity and CSRF protection. Visible, non-idle tabs send a pulse every 15 seconds; user/time buckets deduplicate tabs and devices. Hidden tabs and two-minute idle periods stop counting. This is an estimate of activity, not proof of attention. No browsing history or IP addresses are recorded. Tracking starts on release, including already-signed-in sessions on their first pulse. Visit durations shown are the portion within this week.

Before deploying this release, apply the two usage tables in schema.sql as the database owner and grant SELECT, INSERT, UPDATE on them to marlboro_board_app.
