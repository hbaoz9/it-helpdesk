import { Body, Controller, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard } from '../auth/auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import type { AuthenticatedRequest } from '../auth/auth.types.js';
import { AiService } from './ai.service.js';
import { validateAssistInput } from './ai.validation.js';

@UseGuards(AuthGuard, RolesGuard)
@Controller('api/v1/ai')
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Roles('REQUESTER')
  @Post('assist')
  @HttpCode(200)
  async assist(@Req() request: AuthenticatedRequest, @Body() input: unknown, @Res({ passthrough: true }) response: Response) {
    const description = validateAssistInput(input);
    const controller = new AbortController();
    const cancel = () => { if (!response.writableEnded) controller.abort(); };
    response.once('close', cancel);
    try {
      if (response.destroyed) controller.abort();
      return await this.aiService.assist(request.user.id, description, controller.signal);
    } finally {
      response.off('close', cancel);
    }
  }
}
