import { Body, Controller, ForbiddenException, Get, Param, PayloadTooLargeException, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard.js';
import type { AuthenticatedRequest } from '../auth/auth.types.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { INVENTORY_LIMIT, inventoryId, snapshotInput } from './hardware.dto.js';
import { InventoryService } from './inventory.service.js';

@UseGuards(AuthGuard, RolesGuard)
@Controller('api/v1/inventory')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Roles('REQUESTER')
  @Get('devices/:deviceId/target')
  target(@Req() request: AuthenticatedRequest, @Param('deviceId') id: string) {
    this.requireSecureTransport(request);
    return this.inventory.target(request.user, inventoryId(id));
  }

  @Roles('REQUESTER')
  @Post('devices/:deviceId/snapshot')
  submit(@Req() request: AuthenticatedRequest, @Param('deviceId') id: string, @Body() body: unknown) {
    this.requireSecureTransport(request);
    if (Number(request.headers['content-length']) > INVENTORY_LIMIT) throw new PayloadTooLargeException();
    return this.inventory.submit(request.user, inventoryId(id), snapshotInput(body));
  }

  @Roles('REQUESTER', 'TECHNICIAN', 'SUPERVISOR', 'ADMIN')
  @Get('assets/:assetId/snapshot')
  forAsset(@Req() request: AuthenticatedRequest, @Param('assetId') id: string) {
    this.requireSecureTransport(request);
    return this.inventory.forAsset(request.user, inventoryId(id)).then((snapshot) => ({ snapshot }));
  }

  private requireSecureTransport(request: AuthenticatedRequest) {
    const peer = request.socket.remoteAddress ?? '';
    if (!request.secure && !/^(::1|(?:::ffff:)?127\.0\.0\.1)$/.test(peer)) {
      throw new ForbiddenException('Inventory requires HTTPS outside loopback.');
    }
  }
}
