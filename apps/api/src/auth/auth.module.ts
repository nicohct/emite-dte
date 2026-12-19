import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { EmisoresModule } from '../emisores/emisores.module';
import { ApiKeysController, ApiKeysService } from './api-keys';
import { AuthController } from './auth.controller';
import { AutenticacionGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { UsuariosController, UsuariosService } from './usuarios';

@Global()
@Module({
  imports: [EmisoresModule],
  controllers: [AuthController, UsuariosController, ApiKeysController],
  providers: [
    AuthService,
    UsuariosService,
    ApiKeysService,
    { provide: APP_GUARD, useClass: AutenticacionGuard },
  ],
  exports: [AuthService],
})
export class AuthModule {}
