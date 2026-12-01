
import { ConfigService } from '@nestjs/config';
import {
  Logger,
  ValidationPipe,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';

import { AppModule, ObserveInstrument } from './app.module.js';
import { HttpExceptionFilter } from './common/filters/http-exception.filter.js';
import { setupSwagger } from './swagger.js';

async function bootstrap() {
  const logger = new Logger('Bootstrap');

  const app = await NestFactory.create<NestExpressApplication>(
    AppModule,
    {
      instrument: ObserveInstrument,
      bufferLogs: true,
    },
  );

  app.useLogger(app.get(Logger));

  const config = app.get(ConfigService);

  const nodeEnv = config.get<string>('nodeEnv', 'development');
  const isProduction = nodeEnv === 'production';

  const port = config.get<number>('port', 3000);

  // Trust proxy only when deployed behind a trusted reverse proxy.
  // Configure the value according to your hosting infrastructure.
  const trustProxy = config.get<boolean>('trustProxy', false);

  if (trustProxy) {
    app.set('trust proxy', 1);
  }

  // Query parser
  app.set('query parser', 'extended');

  // Security headers
  app.use(
    helmet({
      contentSecurityPolicy: isProduction
        ? undefined
        : false,
    }),
  );

  // Global exception filter
  app.useGlobalFilters(new HttpExceptionFilter());

  // Global validation
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
      disableErrorMessages: isProduction,
    }),
  );

  // CORS configuration
  const origins = config
    .get<string>('cors.origin', '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({
    origin: origins.length > 0 ? origins : false,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Accept',
    ],
    credentials: true,
    maxAge: 86400,
  });

  // Swagger: development and optionally staging only
  if (!isProduction && config.get<boolean>('swagger.enabled', true)) {
    setupSwagger(app);
  }

  // Graceful shutdown hooks
  app.enableShutdownHooks();

  // Start server
  await app.listen(port, '0.0.0.0');

  logger.log(`Application running in ${nodeEnv} mode`);
  logger.log(`Listening on port ${port}`);
}

bootstrap().catch((error: unknown) => {
  const logger = new Logger('Bootstrap');

  logger.error('Application failed to start');

  if (error instanceof Error) {
    logger.error(error.stack);
  }

  process.exit(1);
});
