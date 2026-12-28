# Digital Voting Management System

The Express server serves the existing HTML, CSS and JavaScript from `public/`. The original prototype pages remain in the project root. MongoDB stores the voting data and login sessions.

## Local setup

1. Install Node.js 22 or 24 and start MongoDB locally, or use a MongoDB Atlas database.
2. Run `npm ci`. Copy `.env.example` to `.env` and set `MONGODB_URI` including the database name. The default is `mongodb://127.0.0.1:27017/VotingDB`. An optional `DB_NAME` overrides the URI database. Set a private random `SESSION_SECRET`.
3. On an empty development database, run `npm run seed` once. This creates a demo election open through seven days from today and hashes account passwords.
4. Run `npm start` and open [the portal](http://localhost:5000). Use the Express server for all pages.

## Deployment

Use a Node.js web service with HTTPS, install command `npm ci`, and start command `npm start`. Set `NODE_ENV=production`, `MONGODB_URI` and a stable random `SESSION_SECRET` in the host's environment. Use a separate database with network access from the host and permission to create collections and indexes. The host can supply `PORT`.

To create the first administrator, temporarily set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in a private shell with the production database configuration. Run `npm run seed -- --admin` once, then remove those two variables. Keep demo accounts out of production. Never commit secrets.

Existing MySQL records are not imported automatically. The MongoDB collections use the original entity and field names, numeric IDs, bcrypt password hashes and YYYY-MM-DD election dates. Voting includes the entire end date in UTC. Election status can be Upcoming, Active or Completed. MongoDB enforces unique student/election pairs for votes and verification.

## Demo accounts

These accounts are inserted by the optional seed file and are for local classroom demonstrations only:

- Student: `1001` / `student123` (verified in the sample election)
- Student: `1002` / `student123` (verified in the sample election)
- Student: `1003` / `student123` (unverified in the sample election)
- Admin: `admin@example.edu` / `admin123`

Change or remove these values before sharing the application beyond a local demo.

## How the application works

1. Admin signs in from the Admin Login page.
2. Admin creates an election and adds shared election positions.
3. Student rows already exist or are created by the admin.
4. Admin registers candidates by choosing a student, election and position.
5. Admin verifies each eligible voter for an election.
6. The election status is set to `Active` for the voting window.
7. A verified student selects a candidate. The backend checks login, election dates/status, verification and candidate membership.
8. The backend inserts one vote. The existing unique `(Student_ID, Election_ID)` constraint prevents another vote even if requests race.
9. Admin ends the election and generates result snapshots. Votes are grouped by candidate, including zero counts for candidates without votes, and saved to `Election_Result`.
10. Results appear after the election has ended. Students can submit complaints, and admins can mark them pending or resolved.

The current application stores one vote per student per election, so the vote form displays candidates from all positions in that election in a single list. To support one vote per position, the unique key and vote workflow would need a schema change; this project preserves the specified constraint.

## Pages

- Landing and separate student/admin sign-in
- Student dashboard, elections, candidate list, vote, results, complaints and profile
- Admin dashboard, student/election/position CRUD, candidate registration, voter verification, read-only vote records, results generation and complaint status management
- Responsive layout with a collapsible mobile navigation

## API overview

Public/authenticated student endpoints:

- `POST /api/student/login`, `POST /api/admin/login`, `POST /api/logout`, `GET /api/me`
- `GET /api/elections`, `GET /api/elections/:id`, `GET /api/elections/:id/candidates`
- `GET /api/students/:id`, `PUT /api/student/profile`, `GET /api/verification-status/:electionId`
- `POST /api/votes`, `GET /api/results/:electionId`
- `POST /api/complaints`, `GET /api/complaints/student/:studentId`

Admin endpoints:

- `GET /api/admin/summary`
- `GET/POST/PUT/DELETE /api/admin/students[/:id]`
- `GET/POST/PUT/DELETE /api/admin/elections[/:id]`
- `GET/POST/PUT/DELETE /api/admin/positions[/:id]`
- `GET/POST/PUT/DELETE /api/admin/candidates[/:id]`
- `GET/POST /api/admin/verification`, `PUT /api/admin/verification/:id`
- `GET /api/admin/votes` (read-only)
- `POST /api/admin/results/:electionId/generate`
- `GET /api/admin/complaints`, `PUT /api/admin/complaints/:id`
