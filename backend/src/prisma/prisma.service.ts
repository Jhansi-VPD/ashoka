import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

function buildSafeDatasourceUrl(): string | undefined {
  const url = process.env.DATABASE_URL;
  if (!url) return url;
  try {
    const parsed = new URL(url);
    const isSupabasePooler = parsed.hostname.endsWith('pooler.supabase.com');
    // Supabase Session Pooler (:5432) caps total project clients at 15; use
    // Transaction Mode (:6543 + pgbouncer=true) at runtime so idle clients do
    // not exhaust EMAXCONNSESSION while Prisma CLI can still use DATABASE_URL.
    if (isSupabasePooler && (parsed.port === '5432' || !parsed.port) && !parsed.searchParams.has('pgbouncer')) {
      parsed.port = '6543';
      parsed.searchParams.set('pgbouncer', 'true');
    }
    if (!parsed.searchParams.has('connection_limit')) {
      parsed.searchParams.set('connection_limit', isSupabasePooler ? '10' : '5');
    }
    if (!parsed.searchParams.has('pool_timeout')) {
      parsed.searchParams.set('pool_timeout', '20');
    }
    if (!parsed.searchParams.has('connect_timeout')) {
      parsed.searchParams.set('connect_timeout', '15');
    }
    return parsed.toString();
  } catch {
    if (/connection_limit=/i.test(url)) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}connection_limit=5`;
  }
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    const datasourceUrl = buildSafeDatasourceUrl();
    super({
      ...(datasourceUrl ? { datasources: { db: { url: datasourceUrl } } } : {}),
      transactionOptions: {
        maxWait: 10000,
        timeout: 30000,
      },
    });
  }

  async onModuleInit() {
    const maxAttempts = 5;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await this.$connect();
        return;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        if (attempt === maxAttempts) {
          throw err;
        }
        this.logger.warn(
          `Database connection attempt ${attempt}/${maxAttempts} failed (${message.split('\n')[0]}); retrying in 2000ms...`
        );
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
