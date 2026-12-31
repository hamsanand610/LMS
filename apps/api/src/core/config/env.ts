import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import {
  AI_FALLBACK_PROVIDER_NAMES,
  AI_PRIMARY_PROVIDER_NAMES,
  AI_TASKS,
  type AiTask,
} from '@lms/shared';

/**
 * Environment contract. Every variable is documented in apps/api/.env.example.
 * Parsing happens once at boot; the process refuses to start on invalid configuration.
 */
const booleanFromString = z
  .string()
  .default('false')
  .transform((v) => ['1', 'true', 'yes', 'on'].includes(v.trim().toLowerCase()));

const csvList = z
  .string()
  .default('')
  .transform((v) =>
    v
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0),
  );

const entriesOf = (value: string) =>
  value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

/**
 * A model's own code, as its provider names it: `gemini-3.8-flash`, `fake-1`, and — with the
 * publisher before it, as Groq names some (ADR-0038) — `openai/gpt-oss-120b`. Every code named must
 * also be one the model registry lists.
 */
const MODEL_CODE = /^(?:[a-z0-9][a-z0-9.-]{0,39}\/)?[a-z0-9][a-z0-9.-]{0,79}$/;
const modelCode = z
  .string()
  .trim()
  .refine((value) => value === '' || MODEL_CODE.test(value), {
    message: 'must be a model code such as gemini-3.8-flash',
  })
  .default('');

/** A provider's API address (ADR-0024: provider addresses come from configuration). */
const providerBaseUrl = (address: string) =>
  z
    .url()
    .refine(
      (value) => {
        // An unreadable address is z.url()'s to report; refinements run after it regardless.
        if (!URL.canParse(value)) return true;
        const url = new URL(value);
        return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password;
      },
      { message: 'must be an http(s) address without credentials' },
    )
    .refine((value) => !value.includes('?') && !value.includes('#'), {
      message: 'must not carry a query or fragment (the key is never in a URL)',
    })
    .default(address);

/** A provider's API key: server-only, and never with a space in it (a paste gone wrong). */
const providerKey = z
  .string()
  .trim()
  .refine((value) => !/\s/.test(value), { message: 'must not contain spaces' })
  .default('');

/** Data classes a deployment may approve for its AI provider (ADR-0024); `restricted` never is. */
export const APPROVABLE_AI_DATA_CLASSES = ['public', 'course', 'personal'] as const;
export type ApprovableAiDataClass = (typeof APPROVABLE_AI_DATA_CLASSES)[number];

/** US dollars per million tokens, as a provider's price list gives them (ADR-0029). */
export interface AiModelCost {
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
}

const envFields = z.object({
  APP_ENV: z.enum(['local', 'staging', 'production']).default('local'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_BASE_URL: z.url().default('http://localhost:4000'),
  WEB_BASE_URL: z.url().default('http://localhost:3000'),
  CLIENT_KEY: z
    .string()
    .regex(/^[a-z0-9-]{2,40}$/, 'CLIENT_KEY must be lowercase letters, digits or hyphens')
    .default('demo'),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error']).default('info'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  /** Connections the API keeps open to PostgreSQL. A dashboard asks for several things at once. */
  DATABASE_POOL_MAX: z.coerce.number().int().min(2).max(100).default(20),

  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  JWT_REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  COOKIE_SECURE: booleanFromString,
  COOKIE_DOMAIN: z.string().default(''),

  CORS_ORIGINS: csvList,

  WORKER_MODE: z.enum(['embedded', 'separate', 'none']).default('embedded'),
  QUEUE_DRIVER: z.enum(['pgboss']).default('pgboss'),

  STORAGE_DRIVER: z.enum(['s3']).default('s3'),
  S3_ENDPOINT: z.string().default(''),
  S3_REGION: z.string().default('us-east-1'),
  S3_ACCESS_KEY: z.string().default(''),
  S3_SECRET_KEY: z.string().default(''),
  S3_BUCKET_PRIVATE: z.string().default('lms-private'),
  S3_BUCKET_PUBLIC: z.string().default('lms-public'),
  S3_FORCE_PATH_STYLE: booleanFromString,
  /** Optional public base URL for the public bucket (CDN); defaults to the endpoint + bucket. */
  S3_PUBLIC_BASE_URL: z.string().default(''),
  /**
   * The address browsers use to reach the store, for signing upload and download links (Phase 6).
   * Empty: S3_ENDPOINT, which is right locally; in containers that is an internal host browsers
   * cannot reach, and outside local a link naming such a host is refused rather than handed out.
   */
  S3_PRESIGN_ENDPOINT: z.string().default(''),
  /**
   * Seals the secrets stored in the database (integration passwords) (Phase 6). Empty: a key
   * derived from JWT_ACCESS_SECRET for this purpose only. Changing it means entering them again.
   */
  DATA_ENCRYPTION_KEY: z
    .string()
    .default('')
    .refine((value) => value === '' || value.length >= 32, {
      message: 'DATA_ENCRYPTION_KEY must be empty or at least 32 characters',
    }),

  EMAIL_DRIVER: z.enum(['smtp', 'brevo', 'none']).default('smtp'),
  BREVO_API_KEY: z.string().default(''),
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().default(1025),
  SMTP_USER: z.string().default(''),
  SMTP_PASSWORD: z.string().default(''),
  SMTP_SECURE: booleanFromString,
  EMAIL_FROM: z.string().default('LMS <no-reply@localhost>'),

  /**
   * Where learner code runs (ADR-0016): `runner` is the sandbox service in apps/runner; `judge0` a
   * Judge0 host; `none` runs nothing, and coding answers wait for a person instead.
   * `browser-sandbox` is the pre-ADR-0016 name for `none` and is read as it.
   */
  EXECUTION_DRIVER: z
    .enum(['runner', 'judge0', 'none', 'browser-sandbox'])
    .default('runner')
    .transform((value) => (value === 'browser-sandbox' ? 'none' : value)),
  RUNNER_URL: z.string().default('http://127.0.0.1:4100'),
  /** Shared with the runner; at least 32 characters. Never logged, never sent anywhere else. */
  RUNNER_TOKEN: z.string().default(''),
  JUDGE0_URL: z.string().default(''),
  JUDGE0_TOKEN: z.string().default(''),

  /**
   * SI Academy AI's provider (ADR-0024): `none` (the default) answers nothing; `fake` is the
   * deterministic stand-in for local development and tests, refused outside local; `gemini` is the
   * first cloud provider (Phase 7B) and needs GEMINI_API_KEY and AI_MODEL. It embeds the knowledge
   * base too, so Groq, which does not, may only stand in for it (AI_FALLBACK_PROVIDER).
   */
  AI_PROVIDER: z.enum(AI_PRIMARY_PROVIDER_NAMES).default('none'),
  /**
   * The model every task uses unless AI_TASK_MODELS names another: one the model registry lists for
   * the provider (`apps/api/src/modules/ai/routing/model-registry.ts`). Empty with `fake`: `fake-1`.
   */
  AI_MODEL: modelCode,
  /** Per-task models (Phase 7B), as `task=model` pairs: `title=gemini-3.5-flash-lite,summarize=…`. */
  AI_TASK_MODELS: z
    .string()
    .default('')
    .transform((value, ctx) => {
      const models: Partial<Record<AiTask, string>> = {};
      for (const entry of entriesOf(value)) {
        const [task = '', model = '', ...rest] = entry.split('=').map((s) => s.trim());
        if (rest.length > 0 || !(AI_TASKS as readonly string[]).includes(task)) {
          ctx.addIssue({
            code: 'custom',
            message: `"${entry}" must be task=model, the task one of ${AI_TASKS.join(', ')}`,
          });
          return z.NEVER;
        }
        if (!MODEL_CODE.test(model) || models[task as AiTask] !== undefined) {
          ctx.addIssue({ code: 'custom', message: `"${entry}": a model code, once per task` });
          return z.NEVER;
        }
        models[task as AiTask] = model;
      }
      return models;
    }),
  /**
   * A second provider whose model stands in when AI_PROVIDER's fails for a reason that may pass —
   * unavailable, overloaded, rate-limited or too slow — before any of the answer was written
   * (ADR-0038): `groq`, for Gemini only, with GROQ_API_KEY and AI_FALLBACK_MODEL. Empty or `none`:
   * no second provider. It is never asked to embed, and never answers what Gemini was refused.
   */
  AI_FALLBACK_PROVIDER: z
    .string()
    .trim()
    .default('')
    .transform((value) => value || 'none')
    .pipe(z.enum(AI_FALLBACK_PROVIDER_NAMES)),
  /**
   * The model that answers when the main one is overloaded or resting after failures (Phase 7B): a
   * model of AI_FALLBACK_PROVIDER when one is set (ADR-0038), else another of AI_PROVIDER's own.
   * Never the fake.
   */
  AI_FALLBACK_MODEL: modelCode,
  /**
   * How long one model may take to answer, streaming included, before its call is abandoned (Phase
   * 7B); a stand-in tried after it has a deadline of its own (ADR-0038).
   */
  AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300_000).default(60_000),
  /**
   * The data classes the configured provider is approved for (ADR-0024), comma-separated. Only
   * `public` until the deployment approves more: `course` for course material, `personal` once the
   * provider's data-use terms are verified and recorded. `restricted` never leaves the platform.
   */
  AI_DATA_CLASSES: z
    .string()
    .default('public')
    .transform((value, ctx) => {
      const classes = [...new Set(entriesOf(value))];
      for (const dataClass of classes) {
        if (!(APPROVABLE_AI_DATA_CLASSES as readonly string[]).includes(dataClass)) {
          ctx.addIssue({
            code: 'custom',
            message:
              dataClass === 'restricted'
                ? 'restricted data never leaves the platform (ADR-0024): it cannot be approved'
                : `"${dataClass}" is not one of ${APPROVABLE_AI_DATA_CLASSES.join(', ')}`,
          });
          return z.NEVER;
        }
      }
      return classes as ApprovableAiDataClass[];
    }),
  /**
   * Estimated prices (ADR-0029), as `model=input/output` in US dollars per million tokens, from the
   * provider's price list: `gemini-3.8-flash=0.50/3.00`. Unlisted models have no cost estimate.
   */
  AI_MODEL_COSTS: z
    .string()
    .default('')
    .transform((value, ctx) => {
      const costs: Record<string, AiModelCost> = {};
      for (const entry of entriesOf(value)) {
        const match = /^([^=\s]+)=(\d{1,6}(?:\.\d{1,6})?)\/(\d{1,6}(?:\.\d{1,6})?)$/.exec(entry);
        if (!match || !MODEL_CODE.test(match[1]!)) {
          ctx.addIssue({
            code: 'custom',
            message: `"${entry}" must be model=input/output, in US dollars per million tokens`,
          });
          return z.NEVER;
        }
        costs[match[1]!] = {
          inputUsdPerMillion: Number(match[2]),
          outputUsdPerMillion: Number(match[3]),
        };
      }
      return costs;
    }),
  /**
   * Each person's daily allowance (ADR-0029; Phase 7C), counted in the institute's time zone: the
   * questions sent to a provider, and the tokens they used, input and output together. Checked
   * before every call; at the limit, the next question is refused until the next day.
   */
  AI_USER_DAILY_REQUESTS: z.coerce.number().int().min(1).max(100_000).default(50),
  AI_USER_DAILY_TOKENS: z.coerce.number().int().min(1000).max(100_000_000).default(100_000),
  /**
   * The institute's monthly AI budget in US dollars (ADR-0029), against the estimates from
   * AI_MODEL_COSTS; empty: no monthly cap (the daily allowances still apply). Set, every model the
   * router may use needs a price, or the API refuses to start: a call it could not count is refused.
   */
  AI_ORG_MONTHLY_BUDGET_USD: z
    .string()
    .trim()
    .default('')
    .transform((value, ctx) => {
      if (value === '') return null;
      const amount = Number(value);
      if (!/^\d{1,7}(\.\d{1,2})?$/.test(value) || amount <= 0) {
        ctx.addIssue({ code: 'custom', message: 'must be an amount in US dollars, such as 25' });
        return z.NEVER;
      }
      return amount;
    }),
  /** The longest answer asked for, in tokens, a thinking model's reasoning included (Phase 7C). */
  AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(256).max(65_536).default(4096),
  /** The fake provider's pause between streamed words, so local streaming can be watched. */
  AI_FAKE_DELAY_MS: z.coerce.number().int().min(0).max(2000).default(0),
  /**
   * The least cosine similarity a passage needs to be evidence for a grounded answer (Phase 8E;
   * ADR-0037), for the active embedding model. Empty: the floor measured for that model, if any;
   * with none, grounded answers are unavailable until one is set (runbook: calibration).
   */
  AI_KNOWLEDGE_ANSWER_MIN_SIMILARITY: z
    .string()
    .trim()
    .default('')
    .transform((value, ctx) => {
      if (value === '') return null;
      const floor = Number(value);
      if (!/^(0(\.\d{1,3})?|1(\.0{1,3})?)$/.test(value) || floor <= 0) {
        ctx.addIssue({
          code: 'custom',
          message: 'must be a similarity above 0 and at most 1, such as 0.62',
        });
        return z.NEVER;
      }
      return floor;
    }),
  /**
   * The model knowledge is embedded with (Phase 8C; ADR-0035): one the embedding registry lists for
   * the provider. Empty: the provider's own default (fake-embedding-2, gemini-embedding-001).
   */
  AI_EMBEDDING_MODEL: modelCode,
  /**
   * The dimension of every stored embedding: the schema's `vector(768)` (ADR-0035). A contract, not
   * a tuning knob: the API refuses to start with another, and only a migration may change it.
   */
  AI_EMBEDDING_DIMENSION: z.coerce.number().int().min(1).max(4096).default(768),
  /**
   * Texts per embedding call to the provider (Phase 8C). Google states no maximum for
   * `batchEmbedContents`; 100 is the platform's own ceiling.
   */
  AI_EMBEDDING_BATCH_SIZE: z.coerce.number().int().min(1).max(100).default(32),
  /**
   * The Gemini API key (Phase 7B). Server-only: it is sent in a request header to the provider and
   * nowhere else — never in a URL, a response, a log line, a job or the database.
   */
  GEMINI_API_KEY: providerKey,
  /** The Gemini API's address and version (ADR-0024: provider addresses come from configuration). */
  GEMINI_BASE_URL: providerBaseUrl('https://generativelanguage.googleapis.com/v1'),
  /**
   * The Groq API key (ADR-0038), for AI_FALLBACK_PROVIDER=groq. Server-only, as Gemini's: sent in a
   * request header to the provider and nowhere else.
   */
  GROQ_API_KEY: providerKey,
  /** Groq's OpenAI-compatible API address (ADR-0038). */
  GROQ_BASE_URL: providerBaseUrl('https://api.groq.com/openai/v1'),

  SEED_ADMIN_EMAIL: z.string().default('superadmin@siacademy.example'),
  SEED_ADMIN_PASSWORD: z.string().default(''),
  SEED_DEMO_PASSWORD: z.string().default(''),
});

/**
 * The fields, and the rule a chosen cloud provider adds: it is configured completely, in every
 * environment (Phase 7B) — and so is the provider that stands in for it (ADR-0038), which only ever
 * stands in for Gemini.
 */
export const envSchema = envFields.superRefine((env, ctx) => {
  if (env.AI_PROVIDER === 'gemini') {
    if (!env.GEMINI_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['GEMINI_API_KEY'],
        message: 'is required when AI_PROVIDER=gemini',
      });
    }
    if (!env.AI_MODEL) {
      ctx.addIssue({
        code: 'custom',
        path: ['AI_MODEL'],
        message: 'is required when AI_PROVIDER=gemini (a model the registry lists)',
      });
    }
  }
  if (env.AI_FALLBACK_PROVIDER === 'groq') {
    if (env.AI_PROVIDER !== 'gemini') {
      ctx.addIssue({
        code: 'custom',
        path: ['AI_FALLBACK_PROVIDER'],
        message: 'groq stands in for Gemini only: it needs AI_PROVIDER=gemini',
      });
    }
    if (!env.GROQ_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['GROQ_API_KEY'],
        message: 'is required when AI_FALLBACK_PROVIDER=groq',
      });
    }
    if (!env.AI_FALLBACK_MODEL) {
      ctx.addIssue({
        code: 'custom',
        path: ['AI_FALLBACK_MODEL'],
        message: 'is required when AI_FALLBACK_PROVIDER=groq (a model the registry lists for groq)',
      });
    }
  }
});

export type AppConfig = z.infer<typeof envSchema>;

/** Loads apps/api/.env (if present) into process.env without overriding existing values, then validates. */
export function loadConfig(overrides: Record<string, string | undefined> = {}): AppConfig {
  const envFile = resolve(process.cwd(), '.env');
  if (existsSync(envFile) && process.env['LMS_SKIP_ENV_FILE'] !== '1') {
    // process.loadEnvFile never overrides variables that are already set.
    process.loadEnvFile(envFile);
  }
  const result = envSchema.safeParse({ ...process.env, ...overrides });
  if (!result.success) {
    const lines = result.error.issues.map(
      (i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`,
    );
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  const config = result.data;
  const problems = sharedEnvironmentProblems(config);
  if (problems.length > 0) {
    throw new Error(
      `This configuration is only fit for local development:\n${problems.map((p) => `  - ${p}`).join('\n')}`,
    );
  }
  return config;
}

/**
 * The values infra/compose.yml and .env.example ship so a laptop works out of the box. They are
 * public, so an environment other people reach must never run on them.
 */
const LOCAL_DATABASE_PASSWORD = 'lms_dev_password';
const LOCAL_STORAGE_SECRET = 'lms_minio_password';

/** Why a staging or production process must not start with this configuration; empty when fine. */
export function sharedEnvironmentProblems(config: AppConfig): string[] {
  if (config.APP_ENV === 'local') return [];
  const problems: string[] = [];
  if (!config.COOKIE_SECURE)
    problems.push('COOKIE_SECURE must be true (the site is served over HTTPS)');
  if (config.JWT_ACCESS_SECRET.startsWith('change-me')) {
    problems.push('JWT_ACCESS_SECRET still has the placeholder value');
  }
  if (config.DATABASE_URL.includes(`:${LOCAL_DATABASE_PASSWORD}@`)) {
    problems.push('DATABASE_URL uses the local development password');
  }
  if (config.S3_SECRET_KEY === LOCAL_STORAGE_SECRET) {
    problems.push('S3_SECRET_KEY is the local development value');
  }
  if (config.EXECUTION_DRIVER === 'runner' && config.RUNNER_TOKEN.length < 32) {
    problems.push('RUNNER_TOKEN must be at least 32 characters');
  }
  // The example files' placeholders are long enough to pass every length check (Phase 6).
  for (const [name, value] of [
    ['JWT_ACCESS_SECRET', config.JWT_ACCESS_SECRET],
    ['S3_ACCESS_KEY', config.S3_ACCESS_KEY],
    ['S3_SECRET_KEY', config.S3_SECRET_KEY],
    ['RUNNER_TOKEN', config.RUNNER_TOKEN],
    ['DATABASE_URL', config.DATABASE_URL],
    ['DATA_ENCRYPTION_KEY', config.DATA_ENCRYPTION_KEY],
    ['GEMINI_API_KEY', config.GEMINI_API_KEY],
    ['GROQ_API_KEY', config.GROQ_API_KEY],
  ] as const) {
    if (value.includes('replace-me')) problems.push(`${name} still has the placeholder value`);
  }
  // The fake AI provider answers anything with canned text: never for real users (ADR-0024).
  if (config.AI_PROVIDER === 'fake') {
    problems.push('AI_PROVIDER=fake is for local development and tests only');
  }
  // The key travels in a header: only over TLS once other people use the site (Phase 7B).
  if (config.AI_PROVIDER === 'gemini' && !config.GEMINI_BASE_URL.startsWith('https://')) {
    problems.push('GEMINI_BASE_URL must be an https address');
  }
  if (config.AI_FALLBACK_PROVIDER === 'groq' && !config.GROQ_BASE_URL.startsWith('https://')) {
    problems.push('GROQ_BASE_URL must be an https address');
  }
  // Public files are linked straight from pages: their address must be one browsers reach.
  if (!isBrowserFacingUrl(config.S3_PUBLIC_BASE_URL)) {
    problems.push('S3_PUBLIC_BASE_URL must be a public https address (not an internal host)');
  }
  return problems;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

/**
 * Whether a URL is one a browser on the internet can use: https, a dotted host name, and neither
 * localhost nor a private address (Phase 6). `http://minio:9000` is not; `https://files.example.com` is.
 */
export function isBrowserFacingUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || !host.includes('.') || host === 'localhost') return false;
  return !/^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
}
