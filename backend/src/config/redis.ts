import { Redis } from 'ioredis';
import { env } from './env.js';
import { logger } from './logger.js';

export function createRedisConnection(name = 'default'): Redis {
  const client = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null, // Required by BullMQ
    enableReadyCheck: true,
    lazyConnect: false,
  });

  client.on('connect', () => {
    logger.debug('Redis connected', { connection: name });
  });

  client.on('error', (err: Error) => {
    logger.error('Redis connection error', { connection: name, error: err.message });
  });

  return client;
}
