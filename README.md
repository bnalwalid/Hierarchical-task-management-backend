# DohaInstitute

Hierarchical task management backend: `Organization -> Department -> Project -> Task`,
with role-based + hierarchy-aware access control and batched activity notifications.

## Stack

- NestJS 11, TypeScript strict mode
- PostgreSQL via Prisma
- JWT auth (passport-jwt)
- `@nestjs/event-emitter` + `@nestjs/schedule` for decoupled notification batching
- `@nestjs/swagger` for interactive API docs

## Running it

Two ways to run this - pick one. Both end up with the API on `localhost:3000`.

### With Docker

```bash
docker compose up --build          # Postgres + API, migrated and ready
docker compose run --rm -e SEED_SCALE=1.0 seed    # separate step - control SEED_SCALE per run
```

Other useful commands:

```bash
docker compose logs -f app         # tail the API's logs
docker compose restart app         # restart just the API (e.g. after an .env change)
docker compose up --build -d app   # rebuild just the API after a code change, detached
docker compose down                # stop everything, keep the Postgres volume
docker compose down -v             # stop everything AND wipe seeded data
```

Postgres is exposed on `localhost:5432` too, if you want to connect a GUI client
(`postgres`/`postgres`/`dohainstitute`). Connection details for the `app`/`seed`
services come from the `x-postgres-env` anchor at the top of `docker-compose.yml`,
not a `.env` file - Compose sets them directly as container environment variables.

### Without Docker (local Node)

Needs a Postgres instance reachable from your machine (the `docker compose up`
above, pointed at just the `postgres` service, works fine for this too: `docker
compose up -d postgres`).

```bash
npm install
cp .env.example .env               # then point the POSTGRES_* vars at your Postgres instance

npm run prisma:migrate -- --name init
npm run seed                       # populate departments/projects/tasks - see Seeding below

npm run start:dev
```

Server listens on `PORT` (default `3000`). Every response is wrapped by a global
interceptor/filter pair - see **Response format** below.

#### Postgres connection

`.env` splits the connection into `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_HOST` /
`POSTGRES_PORT` / `POSTGRES_DB` / `POSTGRES_SCHEMA` instead of one opaque `DATABASE_URL`.
[`src/config/database-url.ts`](src/config/database-url.ts) composes the connection string
from those at runtime - both `PrismaService` and `prisma/seed.ts` pass it straight to the
`PrismaClient` constructor, so `DATABASE_URL` never has to exist as a literal env var for
the app or the seeder.

Prisma's own CLI (`migrate`/`generate`) is the one exception - it reads `DATABASE_URL`
directly from the environment at schema-parse time and can't take a code-computed
override. [`scripts/with-database-url.js`](scripts/with-database-url.js) composes the same
string and injects it just for that command, which is what `npm run prisma:migrate` /
`prisma:generate` / `prisma:deploy` wrap.

## Health check

`GET /health` (unauthenticated - it's for load balancers/orchestrators, not tenants)
pings the database via `@nestjs/terminus`'s `PrismaHealthIndicator` and returns:

```json
{ "status": "ok", "info": { "database": { "status": "up" } }, "error": {}, "details": { "database": { "status": "up" } } }
```

It returns a 503 with `status: "down"` for the failing check if Postgres is unreachable.
The `app` service's Docker healthcheck (`docker-compose.yml`) polls this same endpoint.

## API docs (Swagger)

Interactive docs are served at [`localhost:3000/docs`](http://localhost:3000/docs) -
every route, grouped by resource, **Health** pinned first, groups collapsed by default.
DTO schemas are inferred straight from the TypeScript types via the `@nestjs/swagger`
CLI plugin (`nest-cli.json`), so there's no `@ApiProperty()` noise scattered through
the DTOs.

Every protected controller carries `@ApiBearerAuth()`. Hit "Try it out" on
`POST /auth/login` and the returned token auto-fills the Authorize dialog (a small
`window.fetch` hook in `main.ts` watches for a successful login response and calls
`preauthorizeApiKey` for you) - no manual copy-paste, and it persists across page
reloads. Raw OpenAPI JSON is at `/docs-json` if you want to feed it into another tool
(Postman, an SDK generator, etc).

## Data model

```
Organization
 └── Department  (indexed on organizationId)
      ├── DepartmentManager (join table: which users manage this department)
      └── Project (indexed on departmentId)
           └── Task (indexed on projectId, and on [projectId, status])
                └── TaskAssignee (join table: which users are assigned this task)
```

Full schema: [prisma/schema.prisma](prisma/schema.prisma). Every foreign key has an
index; cascade deletes flow down the hierarchy (deleting a Department deletes its
Projects and Tasks).

### Roles

| Role       | Access                                                                 |
|------------|-------------------------------------------------------------------------|
| `ADMIN`    | Full access to everything, always.                                     |
| `MANAGER`  | Full access to Departments they're linked to (via `DepartmentManager`), and everything under them (Projects, Tasks). |
| `EMPLOYEE` | Access only to Tasks they're explicitly linked to (via `TaskAssignee`). |

## Authorization model

Two guards stack on protected routes:

1. **`RolesGuard`** - coarse check against `@Roles(Role.ADMIN, ...)` metadata.
2. **`HierarchyGuard`** - resolves whether *this specific user* can touch *this
   specific resource*, by walking the hierarchy in a single indexed SQL query.
   Admins short-circuit before any query runs.

Mark a route with `@Resource('task' | 'project' | 'department', paramName?)` and the
guard takes it from there:

```ts
@Patch(':id')
@Roles(Role.ADMIN, Role.MANAGER, Role.EMPLOYEE)
@Resource('task')
update(@Param('id') id: string, @Body() dto: UpdateTaskDto) { ... }
```

The task check is the interesting one - one query resolves `Task -> Project ->
Department` and OR's the two valid access paths (manager of the department, or
employee assigned to the task):

```sql
SELECT 1 FROM "Task" t
JOIN "Project" p ON p.id = t."projectId"
LEFT JOIN "DepartmentManager" dm ON dm."departmentId" = p."departmentId" AND dm."userId" = $1
LEFT JOIN "TaskAssignee" ta ON ta."taskId" = t.id AND ta."userId" = $1
WHERE t.id = $2 AND (dm.id IS NOT NULL OR ta.id IS NOT NULL)
LIMIT 1
```

See [src/common/access-control/access-control.service.ts](src/common/access-control/access-control.service.ts).

## Seeding

`prisma/seed.ts` bulk-inserts with `createMany` in chunks of 5,000 rows, generating
one department's worth of data (projects, tasks, assignments) at a time so memory
stays bounded instead of holding millions of rows in memory at once.

```bash
SEED_SCALE=1.0 npm run seed
```

`SEED_SCALE` (float, default `1.0`) multiplies the base counts:

| Scale | Departments | Projects/dept | Tasks/project |
|-------|-------------|----------------|----------------|
| 1.0   | 100         | 50-80          | 100-200        |
| 2.0   | 200         | 100-160        | 200-400        |

At `SEED_SCALE=1.0` that's roughly 6,500 projects and ~1M tasks, seeded in well
under 2 minutes on a local Postgres instance. All seeded users share the password
`Password123!` (admin is `admin@dohainstitute.dev`).

Note: to keep row counts sane, only the first 2 tasks of each project get employee
assignees (1-3 employees each) - full coverage isn't the point of a perf-focused
seeder, and the guard logic is exercised either way.

## Notification batching

Mutations don't send notifications directly. `ProjectsService`/`TasksService` emit
an `activity.logged` event after a successful update; `ActivityEventsListener`
writes it into the `ActivityEvent` inbox table. `EventEmitter2#emit()` doesn't
await listeners, so the write happens after the response has already gone out -
fully decoupled from the request/response cycle.

Every `NOTIFICATION_BATCH_INTERVAL_MINUTES` (default 5), `NotificationBatchService`
runs and:

1. Groups unprocessed `TASK` events by `projectId`, and `PROJECT` events by
   `departmentId`, via `GROUP BY ... array_agg(id)` - one query per resource type,
   with the exact row ids needed to mark them processed.
2. Turns each group into one message: `"5 tasks updated in Project X"` or
   `"3 projects updated in Department Y"`.
3. Fans that out to every admin plus every manager of the relevant department,
   inserting one `Notification` row per recipient.
4. Marks the source `ActivityEvent` rows processed.

Swap `setInterval` for a BullMQ repeatable job if you need this running across
multiple instances - the aggregation query and fan-out logic don't change.

### Example output

Two tasks updated under "Project 2-1" within one batch window produced this (captured
from a real run, `Logger.log` output plus the resulting `Notification` rows - one per
recipient, here the admin and the department's manager):

```
[NotificationBatchService] 2 tasks updated in Project 2-1
```

```json
[
  {
    "id": "f6c2b537-8fca-4ce0-ac1f-a15e4f68cb2f",
    "userId": "5bcfe749-ae4f-49ef-b27f-79fd4397a1ff",
    "message": "2 tasks updated in Project 2-1",
    "meta": { "count": 2, "projectId": "415b6333-8b0e-4e69-8bfb-a5d1321e6d27" },
    "createdAt": "2026-07-17T00:00:18.901Z",
    "readAt": null
  },
  {
    "id": "b4de0969-23c2-4894-8f23-fa48d4e65d5f",
    "userId": "f729e003-99d4-4636-b6af-b13e777c06ec",
    "message": "2 tasks updated in Project 2-1",
    "meta": { "count": 2, "projectId": "415b6333-8b0e-4e69-8bfb-a5d1321e6d27" },
    "createdAt": "2026-07-17T00:00:18.901Z",
    "readAt": null
  }
]
```

Ten task updates in the same window would still produce exactly one row per recipient -
`"10 tasks updated in Project 2-1"` - not ten separate notifications.

## Response format

Success:

```json
{ "success": true, "data": { "...": "..." }, "timestamp": "2026-07-16T12:00:00.000Z" }
```

Error (from the global `AllExceptionsFilter`, which also maps common Prisma error
codes like unique-constraint violations to sane HTTP statuses):

```json
{
  "success": false,
  "error": { "code": 403, "message": "You do not have access to this task through the organization hierarchy" },
  "path": "/tasks/abc-123",
  "timestamp": "2026-07-16T12:00:00.000Z"
}
```

## API walkthrough (curl)

There's no public self-service signup - `POST /users` is admin-only for all three
roles, on purpose (an `EMPLOYEE` can't grant themselves `MANAGER`). Every account
below is created by an admin, then logs in on its own to get its own token.

```bash
# Login as the seeded admin
curl -s -X POST localhost:3000/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@dohainstitute.dev","password":"Password123!"}'
# => { "success": true, "data": { "accessToken": "...", "user": { ... } } }

export TOKEN="<accessToken from above>"
```

### Creating a user per role

```bash
# ADMIN - full access to everything, always
curl -s -X POST localhost:3000/users \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"email":"second-admin@dohainstitute.dev","password":"Password123!","name":"Second Admin","role":"ADMIN"}'

# MANAGER - gets department access via a separate assignment step below, not at creation
curl -s -X POST localhost:3000/users \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"email":"manager1@dohainstitute.dev","password":"Password123!","name":"Manager One","role":"MANAGER"}'

# EMPLOYEE - gets task access via a separate assignment step below, not at creation
curl -s -X POST localhost:3000/users \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"email":"employee1@dohainstitute.dev","password":"Password123!","name":"Employee One","role":"EMPLOYEE"}'
```

Each returns the new user's `id` - capture those (`$MANAGER_ID`, `$EMPLOYEE_ID`) for the
assignment steps next. Creating the user does **not** grant any access by itself -
`MANAGER`/`EMPLOYEE` are meaningless until linked to a department or task.

### Wiring up the hierarchy

```bash
# Create an organization
curl -s -X POST localhost:3000/organizations \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"Acme Corp"}'

# Create a department under it
curl -s -X POST localhost:3000/departments \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"Engineering","organizationId":"<orgId>"}'

# Grant that MANAGER access to the department (this is the access grant - role alone isn't enough)
curl -s -X POST localhost:3000/users/$MANAGER_ID/departments/<departmentId> \
  -H "Authorization: Bearer $TOKEN"

# Manager logs in with their own credentials
curl -s -X POST localhost:3000/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"manager1@dohainstitute.dev","password":"Password123!"}'
export MANAGER_TOKEN="<accessToken from above>"

# As that manager: create a project
curl -s -X POST localhost:3000/projects \
  -H "Authorization: Bearer $MANAGER_TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"Platform Rewrite","departmentId":"<departmentId>"}'

# Create a task under it
curl -s -X POST localhost:3000/tasks \
  -H "Authorization: Bearer $MANAGER_TOKEN" -H 'Content-Type: application/json' \
  -d '{"title":"Set up CI","projectId":"<projectId>"}'

# Assign the EMPLOYEE to that task (this is the access grant for them)
curl -s -X POST localhost:3000/users/$EMPLOYEE_ID/tasks/<taskId> \
  -H "Authorization: Bearer $MANAGER_TOKEN"

# Employee logs in with their own credentials
curl -s -X POST localhost:3000/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"employee1@dohainstitute.dev","password":"Password123!"}'
export EMPLOYEE_TOKEN="<accessToken from above>"

# As that employee: update task status (allowed - they're assigned to it)
curl -s -X PATCH localhost:3000/tasks/<taskId> \
  -H "Authorization: Bearer $EMPLOYEE_TOKEN" -H 'Content-Type: application/json' \
  -d '{"status":"IN_PROGRESS"}'

# Employee trying a department-level route 403s - EMPLOYEE has no department access, ever
curl -s -o /dev/null -w "%{http_code}\n" localhost:3000/departments \
  -H "Authorization: Bearer $EMPLOYEE_TOKEN"
# => 403

# Wait for the batch window, then check notifications (as admin - they get every department's activity)
curl -s localhost:3000/notifications -H "Authorization: Bearer $TOKEN"
```

## Tests

```bash
npm run test:e2e
```

> `test:e2e` (`test/app.e2e-spec.ts`, `test/setup-test-db.ts`) is AI-generated.

`test/app.e2e-spec.ts` is a single flow-based e2e suite (Jest + Supertest) covering every
endpoint - not mocked, it boots the real Nest app and hits a real Postgres over HTTP.
It walks the same story as the curl walkthrough above: creates a user per role, wires up
the org/department/project/task hierarchy, and asserts both the happy paths *and* the
guard boundaries (a manager can't touch a department they don't manage, an employee can't
reach a task they're not assigned to, nobody can mark someone else's notification read,
and so on).

It runs against its own `dohainstitute_test` database, not whatever you've been
seeding/poking at manually - `test/setup-test-db.ts` creates that database (if missing)
and applies real migrations to it before the suite starts, so it never touches or gets
confused by your dev data. Needs Postgres reachable the same way the app does (`docker
compose up -d postgres` is enough - the API itself doesn't need to be running).

`configureApp()` in [`src/configure-app.ts`](src/configure-app.ts) applies the same
pipes/interceptors/filters the real `main.ts` uses, so the test app behaves identically
to production instead of a stripped-down `TestingModule` default.

## Scripts

| Command                  | What it does                                  |
|---------------------------|------------------------------------------------|
| `npm run start:dev`       | Nest in watch mode                              |
| `npm run seed`            | Runs `prisma/seed.ts` (respects `SEED_SCALE`)   |
| `npm run prisma:generate` | Regenerates the Prisma Client from the schema   |
| `npm run prisma:migrate`  | Creates/applies a dev migration                 |
| `npm run prisma:deploy`   | Applies pending migrations (production)         |
| `npm run test:e2e`        | Runs the e2e suite against a real Postgres      |
| `npm run lint`            | ESLint with autofix                             |
