import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Allow up to 3MB JSON payloads for Live Screen fallback frames (DTO caps at 1.8MB)
  app.useBodyParser('json', { limit: '3mb' });
  app.enableCors({
    origin: process.env.CORS_ORIGIN ?? 'http://localhost:5174',
    credentials: true,
  });
  app.enableShutdownHooks();
  const port = process.env.PORT ?? 3000;
  const host = process.env.HOST;
  if (host) await app.listen(port, host);
  else await app.listen(port);
}
await bootstrap();
