import { Module } from '@nestjs/common';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { PasswordResetController } from './password-reset.controller';
import { PasswordResetService } from './password-reset.service';

@Module({
  controllers: [UsersController, PasswordResetController],
  providers: [UsersService, PasswordResetService],
  exports: [UsersService],
})
export class UsersModule {}
