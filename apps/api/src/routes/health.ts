import { Router, type Request, type Response } from 'express';
import type { ServerConfig } from '../config.ts';

export type DatabaseReadinessCheck = () => Promise<boolean>;

export interface HealthRouterOptions {
  config: ServerConfig;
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
      // Require a real 2xx authenticated PostgREST response (reject 401/403/429/5xx)
      return response.ok;
    } catch {
      return false;
    }
  };
}

export function createHealthRouter({ config, checkDatabase }: HealthRouterOptions): Router {
  const router = Router();
  const verifyDb = checkDatabase ?? createDefaultDatabaseCheck(config);

  router.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(config.geminiApiKey),
      supabaseServerConfigured: Boolean(config.supabaseUrl && config.supabaseServiceRoleKey),
      huaweiOAuthConfigured: Boolean(config.huaweiClientId && config.huaweiClientSecret),
      model: config.geminiPrimaryModel,
      fallbackModel: config.geminiSecondaryModel,
    });
  });

  router.get('/api/health/ready', async (_req: Request, res: Response) => {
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

    const ready = databaseStatus !== 'unreachable' && (!config.isProd || diaryEncryptionConfigured);

    res.status(ready ? 200 : 503).json({
      ok: ready,
      status: ready ? 'ready' : 'degraded',
      environment: config.nodeEnv,
      checks: {
        database: databaseStatus,
        diaryEncryption: diaryEncryptionConfigured ? 'configured' : 'missing',
        geminiAi: config.geminiApiKey ? 'configured' : 'fallback',
      },
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}
