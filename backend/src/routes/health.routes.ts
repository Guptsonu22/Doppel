import { Router } from 'express';
import { Redis } from 'ioredis';
import mongoose from 'mongoose';
import { env } from '../config/env.js';

const router = Router();

let healthRedis: Redis | null = null;

function getHealthRedis(): Redis {
  if (!healthRedis) {
    healthRedis = new Redis(env.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 1500,
    });
    healthRedis.on('error', () => {
      // Errors are surfaced cleanly by the health probe below
    });
  }
  return healthRedis;
}

export async function closeHealthRedis(): Promise<void> {
  if (healthRedis) {
    await healthRedis.quit().catch(() => {
      healthRedis?.disconnect();
    });
    healthRedis = null;
  }
}

router.get('/', async (_req, res) => {
  const mongoReady = mongoose.connection.readyState === 1;

  let redisReady = false;
  try {
    const client = getHealthRedis();
    if (client.status === 'wait') {
      await client.connect();
    }
    const pong = await Promise.race([
      client.ping(),
      new Promise<string>((_, reject) => setTimeout(() => reject(new Error('timeout')), 1500)),
    ]);
    redisReady = pong === 'PONG';
  } catch {
    redisReady = false;
  }

  const healthy = mongoReady && redisReady;
  res.status(healthy ? 200 : 503).json({
    success: healthy,
    message: healthy ? 'Service healthy' : 'Service degraded',
    data: {
      status: healthy ? 'ok' : 'degraded',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      dependencies: {
        mongodb: mongoReady ? 'up' : 'down',
        redis: redisReady ? 'up' : 'down',
      },
    },
  });
});

export default router;
