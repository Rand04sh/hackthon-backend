import { NestFactory } from '@nestjs/core';
import { AdminCliModule } from './admin-cli.module.js';
import { AdminBootstrapService } from './admin-bootstrap.service.js';

async function main() {
  const app = await NestFactory.createApplicationContext(AdminCliModule);
  try {
    const service = app.get(AdminBootstrapService);
    const result = await service.bootstrapAdmin({
      name: process.env.ADMIN_NAME,
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    });
    console.log(`Admin bootstrap complete: ${result.email}`);
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Admin bootstrap failed: ${message}`);
  process.exitCode = 1;
});
