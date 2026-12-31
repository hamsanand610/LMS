import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { FilesModule } from '../files/index.js';
import { SettingsModule } from '../settings/settings.module.js';
import { AccessRequestsController } from './access-requests.controller.js';
import { AccessRequestsService } from './access-requests.service.js';
import { MeController } from './me.controller.js';
import { MeService } from './me.service.js';
import { PrivacyService } from './privacy.service.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [AuthModule, FilesModule, SettingsModule],
  controllers: [UsersController, AccessRequestsController, MeController],
  providers: [UsersService, AccessRequestsService, MeService, PrivacyService],
  exports: [UsersService],
})
export class UsersModule {}
