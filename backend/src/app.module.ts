import { Module } from '@nestjs/common';
import { AdminModule } from './admin/admin.module.js';
import { AssetsModule } from './assets/assets.module.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuthModule } from './auth/auth.module.js';
import { AiModule } from './ai/ai.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { HealthModule } from './health/health.module.js';
import { InventoryModule } from './inventory/inventory.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RemoteSupportModule } from './remote-support/remote-support.module.js';
import { TicketsModule } from './tickets/tickets.module.js';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    AdminModule,
    AiModule,
    HealthModule,
    InventoryModule,
    CategoriesModule,
    AssetsModule,
    TicketsModule,
    RemoteSupportModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
