import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

// Load only gitignored local env files (.env.local first, then .env); never load .env.example
const envLocalPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath, override: false });
}
dotenv.config({ override: false });

const fallbackSecret = crypto.randomBytes(32).toString('hex');

const nodeEnv = process.env.NODE_ENV || 'development';
const isNetlifyRuntime = Boolean(
  process.env.NETLIFY ||
    process.env.SITE_ID ||
    process.env.DEPLOY_ID ||
    process.env.CONTEXT ||
    process.env.AWS_LAMBDA_FUNCTION_NAME,
);

const mysqlConfig = {
  host: (process.env.MYSQL_HOST || '').trim(),
  port: Number(process.env.MYSQL_PORT || 3306),
  user: (process.env.MYSQL_USER || '').trim(),
  password: process.env.MYSQL_PASSWORD || '',
  database: (process.env.MYSQL_DATABASE || '').trim(),
};

const mysqlConfigured = Boolean(mysqlConfig.host && mysqlConfig.user && mysqlConfig.database);
const isAiStudioPreview =
  !isNetlifyRuntime &&
  !mysqlConfigured &&
  (Boolean(process.env.K_SERVICE) || /^https:\/\/ais-(dev|pre)-/.test((process.env.APP_URL || '').trim()));

// Only in local development or AI Studio Preview (never Netlify/MySQL/production), allow .env.example defaults
if (!isNetlifyRuntime && !mysqlConfigured && (nodeEnv !== 'production' || isAiStudioPreview)) {
  const envExamplePath = path.resolve(process.cwd(), '.env.example');
  if (fs.existsSync(envExamplePath)) {
    dotenv.config({ path: envExamplePath, override: false });
  }
}

export const env = {
  nodeEnv,
  isNetlifyRuntime,
  isAiStudioPreview,
  port: Number(process.env.PORT || 3000),
  appUrl: process.env.APP_URL || '',
  sessionSecret: process.env.SESSION_SECRET || fallbackSecret,
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: (process.env.GEMINI_MODEL || 'gemini-4-hydrogen').trim() || 'gemini-4-hydrogen',
  geminiFallbackModel: (process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.1-flash-lite').trim(),
  aiEnabled: process.env.AI_ENABLED !== 'false',
  aiMaxRequestsPerMinute: Math.max(1, Number(process.env.AI_MAX_REQUESTS_PER_MINUTE || 10)),
  aiRetryMaxAttempts: Math.max(0, Math.min(3, Number(process.env.AI_RETRY_MAX_ATTEMPTS ?? 3))),
  aiRetryBaseDelayMs: Math.max(200, Number(process.env.AI_RETRY_BASE_DELAY_MS || 1000)),
  aiCircuitBreakerThreshold: Math.max(2, Number(process.env.AI_CIRCUIT_BREAKER_THRESHOLD || 5)),
  aiCircuitBreakerCooldownMs: Math.max(5000, Number(process.env.AI_CIRCUIT_BREAKER_COOLDOWN_MS || 30000)),
  demoMode: process.env.DEMO_MODE === 'true',
  sqliteDbPath: (process.env.SQLITE_DB_PATH || '').trim(),
  demoResetCode: (process.env.DEMO_RESET_CODE || '').trim(),
  // Strictly allow demo reset ONLY in non-Netlify, non-MySQL local development or AI Studio Preview when explicitly enabled
  demoResetEnabled:
    !isNetlifyRuntime &&
    !mysqlConfigured &&
    (nodeEnv !== 'production' || isAiStudioPreview) &&
    (process.env.DEMO_RESET_ENABLED || '').trim().toLowerCase() === 'true',
  mysql: mysqlConfig,
};

export function isMysqlConfigured(): boolean {
  return mysqlConfigured;
}
