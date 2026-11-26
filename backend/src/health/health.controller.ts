import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { HealthCheckResult, HealthService } from './health.service';

@ApiTags('Health')
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({ summary: 'Check API and PostgreSQL database health' })
  @ApiResponse({ status: 200, description: 'Service and PostgreSQL are healthy' })
  @ApiResponse({ status: 503, description: 'PostgreSQL is unavailable' })
  async getHealth(): Promise<HealthCheckResult> {
    return this.healthService.check();
  }
}
