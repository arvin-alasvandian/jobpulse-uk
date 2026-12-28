# JobPulse UK

A back-end service that collects UK developer job ads daily, extracts the skills they ask for, and serves search and skill trends through an API.

Status: work in progress

## Planned tech stack

- NestJS
- TypeScript
- PostgreSQL
- Prisma
- Redis
- BullMQ
- Docker
- GitHub Actions

## Run locally

```bash
npm install
cp .env.example .env
docker compose up -d
npm run prisma:generate
npm run prisma:deploy
npm run start:dev
```

The API runs at http://localhost:3000.

- `GET /health`: returns 200 if the app is running
- `GET /ready`: returns 200 if the database is reachable, or 503 if it is not

To run the tests:

```bash
npm test
```

## Local services

PostgreSQL and Redis run in Docker. Docker must be running first.

- PostgreSQL: `localhost:5433` (not the default 5432, to avoid clashing with a PostgreSQL already installed on your computer)
- Redis: `localhost:6379`

```bash
docker compose up -d   # start both in the background
docker compose ps      # check that both are healthy
docker compose down    # stop both (database data is kept)
```

I'm building this during my own search for a graduate back-end role, to see which skills UK employers are actually asking for.

## Requirements

- Node.js (run `node -v` and write your version here, e.g. 22 or newer)
- npm