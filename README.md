# Create Express App

> A scalable and well-structured Express.js boilerplate for building modern web applications.

### Start the Application

Navigate to the newly created project directory and install dependencies:

```bash
npm install
# or
yarn
# or
pnpm install
# or
bun install
```

**First, run the development server:**:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Your application will be running at `http://localhost:4000` by default.

### Database (Docker + Prisma)

This project uses PostgreSQL in Docker for local development.

1. Copy env vars and make sure `DATABASE_URL` is set:

```bash
cp .env.example .env
```

Default local database URL:

```bash
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/csci39548?schema=public"
```

2. Start the database container:

```bash
npm run db:up
```

3. Run migrations:

```bash
npm run db:migrate -- --name init_models
```

4. Validate Prisma schema and generate client:

```bash
npx prisma validate
npm run db:generate
```

5. Open Prisma Studio (inspect/create records without endpoints):

```bash
npm run db:studio
```

Useful commands:

```bash
npm run db:logs    # follow Postgres logs
npm run db:down    # stop containers
npm run db:reset   # stop + delete database volume
```

### Temporary Database Testing

You can test schema creation in an isolated throwaway DB without changing your main `.env`.

Create temp DB:

```bash
docker exec -it csci39548-postgres psql -U postgres -c "CREATE DATABASE csci39548_temp;"
```

Apply migration to temp DB:

```bash
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/csci39548_temp?schema=public" npx prisma migrate dev --name temp_test
```

Inspect temp DB:

```bash
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/csci39548_temp?schema=public" npx prisma studio
```

Drop temp DB when done:

```bash
docker exec -it csci39548-postgres psql -U postgres -c "DROP DATABASE csci39548_temp;"
```

### Feedback

If you encounter any issues or have suggestions for improvement, feel free to open an issue on [GitHub](https://github.com/gausalmunirtushar/create-express-app/issues).
