const Redis = require('ioredis');

const COURSE_TTL_SECONDS = 300;

function courseCacheKey(databaseUrl) {
  if (!databaseUrl) return null;
  try {
    const database = new URL(databaseUrl);
    // Keep catalogues from different Neon branches in separate keys.
    return ['cache:courses:v1', database.host, database.pathname, database.username].join(':');
  } catch {
    return null;
  }
}

const key = courseCacheKey(process.env.DATABASE_URL);
const redisUrl = process.env.REDIS_URL;
const redis = key && /^rediss?:\/\//i.test(redisUrl || '')
  ? new Redis(redisUrl, {
      connectTimeout: 750,
      commandTimeout: 250,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 0,
      retryStrategy: () => 2000,
    })
  : null;

async function readCourses() {
  if (redis?.status !== 'ready') return null;

  try {
    const value = await redis.get(key);
    if (value === null) return null;
    const rows = JSON.parse(value);
    return Array.isArray(rows) ? rows : null;
  } catch {
    return null;
  }
}

async function cacheCourses(rows) {
  if (redis?.status !== 'ready') return;

  try {
    await redis.set(key, JSON.stringify(rows), 'EX', COURSE_TTL_SECONDS);
  } catch {
    // The database result is still valid when the optional cache is unavailable.
  }
}

module.exports = { readCourses, cacheCourses };
