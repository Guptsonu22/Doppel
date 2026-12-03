import dotenv from 'dotenv';
import path from 'node:path';
import { z } from 'zod';

// Load .env from either workspace root or backend directory
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const DEV_FALLBACK_JWT_SECRET = 'dev-only-jwt-secret-override-in-env-32-chars';
const TEST_FALLBACK_JWT_SECRET = 'test-only-jwt-secret-key-minimum-32-chars';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/doppel_reminders'),
  REDIS_URL: z.string().min(1).default('redis://127.0.0.1:6379'),
  JWT_SECRET: z
    .string()
    .min(16)
    .default(
      process.env.NODE_ENV === 'test'
        ? TEST_FALLBACK_JWT_SECRET
        : DEV_FALLBACK_JWT_SECRET
    ),
  JWT_EXPIRES_IN: z.string().default('7d'),
  SCHEDULER_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(10000),
  DISPATCHER_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(3000),
  SCHEDULER_BATCH_SIZE: z.coerce.number().int().positive().max(1000).default(100),
  DISPATCHER_BATCH_SIZE: z.coerce.number().int().positive().max(1000).default(100),
  WORKER_CONCURRENCY: z.coerce.number().int().positive().max(100).default(10),
  WORKER_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(50),
  WORKER_RATE_LIMIT_DURATION_MS: z.coerce.number().int().positive().default(1000),
  NOTIFICATION_PROVIDER: z.enum(['mock']).default('mock'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.issues);
  process.exit(1);
}

if (
  parsed.data.NODE_ENV === 'production' &&
  (!process.env.JWT_SECRET ||
    parsed.data.JWT_SECRET === DEV_FALLBACK_JWT_SECRET ||
    parsed.data.JWT_SECRET === TEST_FALLBACK_JWT_SECRET)
) {
  console.error('FATAL: A strong custom JWT_SECRET must be explicitly set in production');
  process.exit(1);
}

export const env = parsed.data;
