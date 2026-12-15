import { Hono } from 'hono';
import type { ServerConfig } from '../config.ts';
import type { TokenVerifier } from '../middleware/authJwt.ts';
import type { DatabaseReadinessCheck } from '../routes/health.ts';
import { buildOpenApiSpec } from '../routes/openapi.ts';
import type { FinanceStore } from '../services/financeStore.ts';
import { createHonoFinancesRouter } from './routes/finances.ts';

export interface CreateHonoAppOptions {
  config: ServerConfig;
  financeStore: FinanceStore;
  verifyToken: TokenVerifier;
  checkDatabase?: DatabaseReadinessCheck;
}

function createDefaultDatabaseCheck(config: ServerConfig): DatabaseReadinessCheck {
  return async () => {
    const apiKey = config.supabaseServiceRoleKey || config.supabaseAnonKey;
    if (!config.supabaseUrl || !apiKey) {
      return false;
    }

    try {
      const baseUrl = config.supabaseUrl.replace(/\/+$/, '');
      const response = await fetch(`${baseUrl}/rest/v1/categories?select=id&limit=1`, {
        method: 'GET',
        headers: {
          apikey: apiKey,
          Authorization: `Bearer ${apiKey}`,
        },
        signal: AbortSignal.timeout(4000),
      });
      return response.ok;
    } catch {
      return false;
    }
  };
}

const SCALAR_DOCS_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Chestlist API Reference</title>
    <style>
      body { margin: 0; background: #F4ECE8; color: #2B211E; font-family: system-ui, sans-serif; }
      header { padding: 14px 20px; border-bottom: 1px solid rgba(43,33,30,0.12); background: #FAF7F5; display: flex; justify-content: space-between; align-items: center; }
      header a { color: #A54E35; font-weight: 700; text-decoration: none; }
    </style>
  </head>
  <body>
    <header>
      <strong>Chestlist OpenAPI 3.1 Reference (Hono + Zod)</strong>
      <a href="/api/openapi.json">Raw openapi.json</a>
    </header>
    <script id="api-reference" data-url="/api/openapi.json"></script>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
  </body>
</html>`;

export function createHonoApp(options: CreateHonoAppOptions) {
  const { config, financeStore, verifyToken } = options;
  const verifyDb = options.checkDatabase ?? createDefaultDatabaseCheck(config);
  const openApiSpec = buildOpenApiSpec();
  const financesRouter = createHonoFinancesRouter({ store: financeStore, verifyToken });

  const app = new Hono()
    .get('/api/health', (c) => {
      return c.json({
        ok: true,
        runtime: 'hono',
        geminiConfigured: Boolean(config.geminiApiKey),
        supabaseServerConfigured: Boolean(config.supabaseUrl && config.supabaseServiceRoleKey),
        huaweiOAuthConfigured: Boolean(config.huaweiClientId && config.huaweiClientSecret),
        model: config.geminiPrimaryModel,
        fallbackModel: config.geminiSecondaryModel,
      });
    })
    .get('/api/health/ready', async (c) => {
      const supabaseConfigured = Boolean(
        config.supabaseUrl && (config.supabaseServiceRoleKey || config.supabaseAnonKey)
      );
      const diaryEncryptionConfigured = Boolean(config.diaryEncryptionKey);

      let databaseStatus: 'ok' | 'unreachable' | 'in-memory' = 'in-memory';
      if (supabaseConfigured) {
        const reachable = await verifyDb();
        databaseStatus = reachable ? 'ok' : 'unreachable';
      } else if (config.isProd) {
        databaseStatus = 'unreachable';
      }

      const ready =
        databaseStatus !== 'unreachable' && (!config.isProd || diaryEncryptionConfigured);

      return c.json(
        {
          ok: ready,
          status: ready ? ('ready' as const) : ('degraded' as const),
          environment: config.nodeEnv,
          checks: {
            database: databaseStatus,
            diaryEncryption: diaryEncryptionConfigured
              ? ('configured' as const)
              : ('missing' as const),
            geminiAi: config.geminiApiKey ? ('configured' as const) : ('fallback' as const),
          },
          timestamp: new Date().toISOString(),
        },
        ready ? 200 : 503
      );
    })
    .get('/api/openapi.json', (c) => {
      c.header('Cache-Control', 'public, max-age=300');
      return c.json(openApiSpec);
    })
    .get('/api/docs', (c) => {
      return c.html(SCALAR_DOCS_HTML);
    })
    .route('/api/v1/finances', financesRouter);

  return app;
}

export type HonoAppType = ReturnType<typeof createHonoApp>;
