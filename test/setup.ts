const TEST_DATABASE_URL =
  "postgresql://postgres:postgres@localhost:5434/dendalar_test?schema=public";

// These must be set before any module imports the config or the Prisma client.
// dotenv never overrides a variable that is already set, so .env is ignored here.
if (!process.env.TEST_DATABASE_URL) {
  process.env.TEST_DATABASE_URL = TEST_DATABASE_URL;
}
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.JOBS_ENABLED = "false";
process.env.REVENUECAT_WEBHOOK_SECRET = "test-secret";
process.env.REVENUECAT_API_KEY = "";
// seeded Chechen-English course (c0000001-...-000000000001)
process.env.DEFAULT_COURSE_ID = "c0000001-0000-4000-8000-000000000001";
if (!process.env.JWT_ACCESS_SECRET) {
  process.env.JWT_ACCESS_SECRET = "test-access-secret";
}
