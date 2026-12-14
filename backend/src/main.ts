import 'dotenv/config';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { type NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import * as compression from 'compression';
import * as cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { AppModule } from './app.module';
import { invalidateSharedCache } from './common/ttl-cache';

function resolvePublicDir(): string | undefined {
  return [
    join(__dirname, '..', 'public'),
    join(__dirname, '..', '..', 'public'),
    join(process.cwd(), 'public'),
    join(process.cwd(), 'backend', 'public'),
  ]
    .map((dir) => resolve(dir))
    .find((dir) => existsSync(join(dir, 'index.html')));
}

async function bootstrap() {
  // rawBody is required for Razorpay webhook HMAC verification over the exact bytes sent by the gateway
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  // Security headers. CSP stays off here because this server returns JSON and
  // static assets only; the Next.js app sets its own document policy.
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  app.use(compression({ threshold: 1024 }));
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      const url = req.originalUrl || req.url || '';
      const skipSharedInvalidation =
        url.includes('/auth/') ||
        url.includes('/notifications/') ||
        url.includes('/portal/state');
      if (!skipSharedInvalidation) {
        res.on('finish', () => {
          if (res.statusCode < 400) {
            invalidateSharedCache();
          }
        });
      }
    }
    next();
  });
  app.useBodyParser('json', { limit: '10mb' });
  const publicDir = resolvePublicDir();
  if (publicDir) {
    app.useStaticAssets(publicDir, { maxAge: '1d' });
    const expressApp = app.getHttpAdapter().getInstance();
    expressApp.get('/api/v1', (_req: Request, res: Response) => {
      res.sendFile(join(publicDir, 'index.html'));
    });
  }
  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  const rawCors = process.env.CORS_ORIGIN || 'http://localhost:3000';
  const allowedOrigins = rawCors
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  app.enableCors({
    origin: [...allowedOrigins, /^http:\/\/localhost:\d+$/, /^http:\/\/127\.0\.0\.1:\d+$/],
    credentials: true,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })
  );

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Ashoka CMS API')
    .setDescription('Centralized NestJS + Prisma + Supabase API for Ashoka College Management System')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);

  const port = Number(process.env.PORT) || 4000;
  await app.listen(port);
  console.log(`Ashoka CMS Backend running on http://localhost:${port}/api/v1 (Docs: /api/docs)`);
}

bootstrap();
