import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { DemoService } from './demo.service.js';
import { InvitationService } from './invitation.service.js';

@Module({
  imports: [SettingsModule],
  controllers: [AuthController],
  providers: [AuthService, DemoService, InvitationService],
  exports: [AuthService, DemoService, InvitationService],
})
export class AuthModule {}
