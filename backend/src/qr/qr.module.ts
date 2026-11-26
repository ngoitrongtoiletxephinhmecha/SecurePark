import { Module } from '@nestjs/common';
import { QrVerifyThrottlerGuard } from './guards/qr-verify-throttler.guard';
import { QrController } from './qr.controller';
import { QrService } from './qr.service';

@Module({
  controllers: [QrController],
  providers: [QrService, QrVerifyThrottlerGuard],
  exports: [QrService],
})
export class QrModule {}
