import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config();

const rawPort = Number.parseInt(process.env.PORT || '3000', 10);

export const config = {
  port: Number.isFinite(rawPort) ? rawPort : 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret: process.env.JWT_SECRET || 'krikbuzz-dev-secret-change-in-production-9f8e7d',
  dbPath:
    process.env.DB_PATH ||
    (process.env.VERCEL ? '/tmp/krikbuzz.sqlite' : path.resolve(process.cwd(), 'data', 'krikbuzz.sqlite')),

  adminEmail: (process.env.ADMIN_EMAIL || 'admin@krikbuzz.live').toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || 'Admin@12345',
  adminName: process.env.ADMIN_NAME || 'Match Admin',

  simulatorEnabled: process.env.SIMULATOR_ENABLED !== 'false',
  simulatorIntervalMs: Math.max(
    500,
    Number.parseInt(process.env.SIMULATOR_INTERVAL_MS || '2500', 10) || 2500
  ),
  demoOversPerInnings: Math.max(
    2,
    Math.min(20, Number.parseInt(process.env.DEMO_OVERS_PER_INNINGS || '5', 10) || 5)
  ),
  demoLoopPauseMs: Math.max(
    0,
    Number.parseInt(process.env.DEMO_LOOP_PAUSE_MS || '6000', 10) || 6000
  ),

  redisUrl: process.env.REDIS_URL || '',
  instanceId: process.env.INSTANCE_ID || `inst-${process.pid}`,

  llm: {
    provider: (process.env.LLM_PROVIDER || '').toLowerCase(),
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-2.0-flash',
    groqApiKey: process.env.GROQ_API_KEY || '',
    groqModel: process.env.GROQ_MODEL || 'llama-3.1-8b-instant',
    openrouterApiKey: process.env.OPENROUTER_API_KEY || '',
    openrouterModel: process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.1-8b-instruct:free',
    openaiApiKey: process.env.OPENAI_API_KEY || '',
    openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
  },

  chatRateLimit: {
    maxMessages: 5,
    windowMs: 10_000,
  },
};

export function resolveLlmProvider(llm = config.llm) {
  if (llm.provider === 'gemini' && llm.geminiApiKey) return 'gemini';
  if (llm.provider === 'groq' && llm.groqApiKey) return 'groq';
  if (llm.provider === 'openrouter' && llm.openrouterApiKey) return 'openrouter';
  if (llm.provider === 'openai' && llm.openaiApiKey) return 'openai';
  if (llm.provider === 'local' || llm.provider === 'mock') return 'local';

  // Auto-detect if a key is provided without explicit LLM_PROVIDER
  if (llm.geminiApiKey) return 'gemini';
  if (llm.groqApiKey) return 'groq';
  if (llm.openrouterApiKey) return 'openrouter';
  if (llm.openaiApiKey) return 'openai';
  return 'local';
}
