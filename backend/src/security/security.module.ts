import { Global, Module } from '@nestjs/common';
import { ThrottlerStorageService } from '@nestjs/throttler';
import { AlertEngineService } from './alert-engine.service';
import { AuditService } from './audit.service';
import { DeviceAttestationController } from './device-attestation.controller';
import { DeviceAttestationService } from './device-attestation.service';
import { RedisThrottlerStorage } from './redis-throttler.storage';
import { SecurityCleanupService } from './security-cleanup.service';
import { SecurityController } from './security.controller';
import { SecurityService } from './security.service';

@Global()
@Module({
  controllers: [SecurityController, DeviceAttestationController],
  providers: [
    AuditService,
    AlertEngineService,
    SecurityService,
    SecurityCleanupService,
    DeviceAttestationService,
    ThrottlerStorageService,
    RedisThrottlerStorage,
  ],
  exports: [
    AuditService,
    AlertEngineService,
    SecurityCleanupService,
    DeviceAttestationService,
    ThrottlerStorageService,
    RedisThrottlerStorage,
  ],
})
export class SecurityModule {}
