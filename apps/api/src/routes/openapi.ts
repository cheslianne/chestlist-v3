export function buildOpenApiSpec() {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Chestlist API',
      version: '4.0.0-alpha.1',
      description:
        'Same-origin BFF and API layer for Chestlist (Personal Finance & Life Operating System). All monetary amounts use integer PHP centavos (BIGINT). Protected routes enforce Supabase JWT authentication and PostgreSQL RLS.',
    },
    servers: [
      {
        url: '/',
        description: 'Same-origin deployment (Render / Docker / Local)',
      },
    ],
    tags: [
      { name: 'Health', description: 'Liveness and readiness probes' },
      {
        name: 'Finances',
        description:
          'Hono + Zod ACID ledger, wallets, savings goals, and debt payments (PL/pgSQL RPCs)',
      },
      {
        name: 'AI',
        description: 'Gemini/Groq expense categorization, diary mood reading, and song discovery',
      },
      { name: 'Diary', description: 'Server PIN-locked AES-256-GCM encrypted diary (ADR-006)' },
      {
        name: 'Planner',
        description: 'Today, Calendar, .ics import, Focus Timer, and Sunday Reset',
      },
      {
        name: 'Habits & Compass',
        description: 'Habit Forest, 6-Area Life Compass, and Yearly Goals',
      },
      {
        name: 'Energy & Cycle',
        description:
          'Sleep, Energy Arc, opt-in Menstrual Cycle (RA 10173 SPI), Huawei sync, and Day Coach',
      },
      {
        name: 'Bookshelf',
        description: 'Unlocked monthly photo calendar and Shelf of Years (ADR-017)',
      },
      { name: 'Companion', description: 'Chesty companion and append-only Stars ledger' },
      {
        name: 'Integrations',
        description: 'Huawei Health Kit Cloud OAuth and Spotify PKCE bridge',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Supabase Auth access token (user_id derived strictly from verified token).',
        },
        notesUnlockCookie: {
          type: 'apiKey',
          in: 'cookie',
          name: 'chestlist_notes_unlock',
          description: '10-minute sliding HttpOnly cookie issued after server PIN verification.',
        },
        healthSyncToken: {
          type: 'apiKey',
          in: 'header',
          name: 'X-Health-Sync-Token',
          description:
            'Personal SHA-256 hashed webhook token for Infinix Android MacroDroid/Tasker sync.',
        },
      },
      schemas: {
        ErrorEnvelope: {
          type: 'object',
          required: ['data', 'error'],
          properties: {
            data: { type: 'null' },
            error: {
              type: 'object',
              required: ['code', 'message'],
              properties: {
                code: { type: 'string' },
                message: { type: 'string' },
              },
            },
          },
        },
        HealthResponse: {
          type: 'object',
          required: ['ok'],
          properties: {
            ok: { type: 'boolean' },
            geminiConfigured: { type: 'boolean' },
            supabaseServerConfigured: { type: 'boolean' },
            huaweiOAuthConfigured: { type: 'boolean' },
            model: { type: 'string' },
            fallbackModel: { type: 'string' },
          },
        },
        ReadinessResponse: {
          type: 'object',
          required: ['ok', 'status', 'checks', 'timestamp'],
          properties: {
            ok: { type: 'boolean' },
            status: { type: 'string', enum: ['ready', 'degraded'] },
            environment: { type: 'string' },
            checks: {
              type: 'object',
              properties: {
                database: { type: 'string', enum: ['ok', 'unreachable', 'in-memory'] },
                diaryEncryption: { type: 'string', enum: ['configured', 'missing'] },
                geminiAi: { type: 'string', enum: ['configured', 'fallback'] },
              },
            },
            timestamp: { type: 'string', format: 'date-time' },
          },
        },
      },
    },
    paths: {
      '/api/health': {
        get: {
          tags: ['Health'],
          summary: 'Liveness probe',
          responses: {
            '200': {
              description: 'Process is alive',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/HealthResponse' } },
              },
            },
          },
        },
      },
      '/api/health/ready': {
        get: {
          tags: ['Health'],
          summary: 'Readiness probe verifying database connectivity and required secrets',
          responses: {
            '200': {
              description: 'Service is ready for traffic',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ReadinessResponse' } },
              },
            },
            '503': {
              description: 'Service is degraded or missing required production configuration',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ReadinessResponse' } },
              },
            },
          },
        },
      },
      '/api/v1/ai/categorize-expense': {
        post: {
          tags: ['AI'],
          summary:
            'Categorize an expense against user categories via Gemini with deterministic fallback',
          security: [{ bearerAuth: [] }],
          responses: {
            '200': { description: 'Categorized expense result' },
            '401': { description: 'Unauthorized' },
          },
        },
      },
      '/api/v1/ai/analyze-note': {
        post: {
          tags: ['AI'],
          summary: 'Analyze diary mood, language, energy, themes, and concise reflection',
          security: [{ bearerAuth: [] }],
          responses: {
            '200': { description: 'Structured mood analysis' },
            '401': { description: 'Unauthorized' },
          },
        },
      },
      '/api/v1/notes/security/status': {
        get: {
          tags: ['Diary'],
          summary: 'Check PIN configuration, lockout state, and active unlock cookie status',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Diary lock status' } },
        },
      },
      '/api/v1/notes/unlock': {
        post: {
          tags: ['Diary'],
          summary:
            'Verify 4-digit PIN (scrypt + 5-attempt lockout) and issue 10m sliding HttpOnly cookie',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Unlocked' }, '423': { description: 'Locked out' } },
        },
      },
      '/api/v1/notes': {
        get: {
          tags: ['Diary'],
          summary: 'List decrypted diary entries (requires active PIN unlock cookie)',
          security: [{ bearerAuth: [], notesUnlockCookie: [] }],
          responses: {
            '200': { description: 'Decrypted diary entries' },
            '423': { description: 'Diary locked' },
          },
        },
      },
      '/api/v1/planner/dashboard': {
        get: {
          tags: ['Planner'],
          summary: 'Fetch Today planner state, Top 3 priorities, queues, and companion progress',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Planner dashboard payload' } },
        },
      },
      '/api/v1/reviews/sunday-reset': {
        get: {
          tags: ['Planner'],
          summary:
            'Aggregate ending week accomplished vs unaccomplished tasks, habits, energy, and finance recap',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Sunday Reset summary' } },
        },
      },
      '/api/v1/habits/monthly': {
        get: {
          tags: ['Habits & Compass'],
          summary:
            'Fetch monthly habit grid, 5-stage Growing Habit Tree, Daily Forest, and streaks',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Monthly habit telemetry' } },
        },
      },
      '/api/v1/compass/overview': {
        get: {
          tags: ['Habits & Compass'],
          summary: 'Fetch 6 Areas of Life Compass, Goals & Sub-Goals, and Word of the Year',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Compass & goals overview' } },
        },
      },
      '/api/v1/energy-cycle/dashboard': {
        get: {
          tags: ['Energy & Cycle'],
          summary:
            'Fetch sleep, energy arc, opt-in menstrual cycle phase, and daily capacity minutes',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Energy & Cycle dashboard' } },
        },
      },
      '/api/v1/energy-cycle/health-sync': {
        post: {
          tags: ['Energy & Cycle'],
          summary:
            'Token-authenticated webhook for Infinix Android MacroDroid/Tasker biometric sync',
          security: [{ healthSyncToken: [] }],
          responses: {
            '200': { description: 'Biometrics synced' },
            '401': { description: 'Invalid sync token' },
          },
        },
      },
      '/api/v1/bookshelf/years': {
        get: {
          tags: ['Bookshelf'],
          summary:
            'Fetch Shelf of Years monthly photo books (unlocked sub-tab with private signed URLs)',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Yearly bookshelf payload' } },
        },
      },
      '/api/v1/integrations/intervals/status': {
        get: {
          tags: ['Integrations'],
          summary: 'Whether Huawei watch data arrives through Intervals.icu for this account',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: '{ connected, lastSyncedAt }' } },
        },
      },
      '/api/v1/integrations/intervals/sync': {
        post: {
          tags: ['Integrations'],
          summary: 'Read sleep, resting heart rate, steps and workouts from Intervals.icu',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: '{ skipped, daysUpdated, workoutsAdded }' } },
        },
      },
      '/api/v1/integrations/huawei/status': {
        get: {
          tags: ['Integrations'],
          summary: 'Check Huawei Health Kit Cloud OAuth connection status (tokens never exposed)',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Huawei integration status' } },
        },
      },
      '/api/v1/companion': {
        get: {
          tags: ['Companion'],
          summary:
            'Fetch Chesty companion evolution state, append-only Stars balance, and closet inventory (Hono RPC)',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Companion state' } },
        },
      },
      '/api/v1/compass/goals': {
        get: {
          tags: ['Habits & Compass'],
          summary: 'Fetch 6-Area Life Compass items, yearly goals, and Word of the Year (Hono RPC)',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Compass and goals payload' } },
        },
      },
      '/api/v1/checkins/day': {
        get: {
          tags: ['Planner'],
          summary: 'Fetch daily morning/night check-in, auto-synced metrics, and streak (Hono RPC)',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Daily check-in payload' } },
        },
        put: {
          tags: ['Planner'],
          summary:
            'Save morning, night, or edited daily check-in with Planner/Energy sync (Hono RPC)',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Saved daily check-in payload' } },
        },
      },
      '/api/v1/achievements': {
        get: {
          tags: ['Companion'],
          summary: 'List personal achievement shelf items (Hono RPC)',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Achievements list' } },
        },
      },
      '/api/v1/cravings': {
        get: {
          tags: ['Finances'],
          summary: 'List cravings vs buys with annual resisted/bought totals (Hono RPC)',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Cravings list and totals' } },
        },
      },
      '/api/v1/letters/{year}': {
        parameters: [
          {
            name: 'year',
            in: 'path',
            required: true,
            schema: { type: 'integer', minimum: 2020, maximum: 2100 },
          },
        ],
        get: {
          tags: ['Companion'],
          summary: 'Check or read sealed letter to future self (body opens Dec 1, Hono RPC)',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Future letter status' } },
        },
      },
      '/api/v1/reminders': {
        get: {
          tags: ['Integrations'],
          summary:
            'Fetch Web Push reminder settings, VAPID public key, and subscribed device count (Hono RPC)',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Reminders configuration' } },
        },
      },
      '/api/v1/finances/snapshot': {
        get: {
          tags: ['Finances'],
          summary:
            'Fetch reconciled accounts (R-36), active transactions, weekly budget, savings goals, and debts (Hono RPC)',
          security: [{ bearerAuth: [] }],
          responses: {
            '200': { description: 'Finance snapshot payload' },
            '401': { description: 'Unauthorized' },
          },
        },
      },
      '/api/v1/finances/accounts': {
        post: {
          tags: ['Finances'],
          summary:
            'Create a manual wallet account (bank, ewallet, digital_bank, cash_stash; last4 max)',
          security: [{ bearerAuth: [] }],
          responses: {
            '201': { description: 'Account created' },
            '400': { description: 'Validation error' },
          },
        },
      },
      '/api/v1/finances/accounts/{id}/balance': {
        post: {
          tags: ['Finances'],
          summary:
            'Atomically confirm or adjust account balance via adjust_account_balance_atomic RPC (R-2)',
          security: [{ bearerAuth: [] }],
          responses: {
            '200': { description: 'Adjusted balance delta' },
            '404': { description: 'Account not found' },
          },
        },
      },
      '/api/v1/finances/transactions': {
        post: {
          tags: ['Finances'],
          summary:
            'Record an integer-centavo transaction with optional Idempotency-Key deduplication',
          security: [{ bearerAuth: [] }],
          responses: {
            '201': { description: 'Transaction created' },
            '400': { description: 'Validation error' },
          },
        },
      },
      '/api/v1/finances/budget': {
        put: {
          tags: ['Finances'],
          summary: 'Update weekly PHP centavo allowance target',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Weekly budget updated' } },
        },
      },
      '/api/v1/finances/goals/{id}/deposits': {
        post: {
          tags: ['Finances'],
          summary:
            'Record an atomic Alkansya savings deposit via record_goal_deposit_atomic RPC (with cross-account transfer & idempotency)',
          security: [{ bearerAuth: [] }],
          responses: {
            '201': { description: 'Deposit recorded' },
            '404': { description: 'Goal not found' },
          },
        },
      },
      '/api/v1/finances/debts/{id}/payments': {
        post: {
          tags: ['Finances'],
          summary:
            'Record an atomic debt payment via record_debt_payment_atomic RPC enforcing R-17 overpayment guard',
          security: [{ bearerAuth: [] }],
          responses: {
            '201': { description: 'Payment recorded' },
            '422': { description: 'Overpayment rejected (R-17)' },
          },
        },
      },
    },
  };
}
