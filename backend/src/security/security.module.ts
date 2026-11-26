import { Global, Module } from '@nestjs/common';
import { ThrottlerStorageService } from '@nestjs/throttler';
import { AlertEngineService } from './alert-engine.service';
import { AuditService } from './audit.service';
import { SecurityController } from './security.controller';
import { SecurityService } from './security.service';

@Global()
@Module({
  controllers: [SecurityController],
  providers: [AuditService, AlertEngineService, SecurityService, ThrottlerStorageService],
  exports: [AuditService, AlertEngineService, ThrottlerStorageService],
})
export class SecurityModule {}
