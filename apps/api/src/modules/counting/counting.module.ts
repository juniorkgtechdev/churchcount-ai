import { Body, Controller, Get, Module, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CountCategory, DetectionDirection, PersonType } from '@prisma/client';
import { IsDateString, IsEnum, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import { CountingService } from './counting.service';
import { CountingGateway } from './counting.gateway';
import { AiHmacGuard } from '../../common/guards/ai-hmac.guard';
import { AuthenticatedUser, CurrentUser, Public, RequirePermissions, resolveTenantChurchId } from '../../common/decorators/auth.decorators';

class AiDetectionDto {
  @IsString() churchId!: string;
  @IsString() serviceSessionId!: string;
  @IsString() entranceId!: string;
  @IsString() cameraId!: string;
  @IsString() externalEventId!: string;
  @IsString() trackerId!: string;
  @IsString() reidClusterId!: string;
  @IsEnum(DetectionDirection) direction!: DetectionDirection;
  @IsEnum(['ADULT', 'CHILD']) visualCategoryHint!: 'ADULT' | 'CHILD';
  @IsNumber() @Min(0) @Max(1) visualConfidence!: number;
  @IsOptional() @IsEnum(PersonType) matchedPersonType?: PersonType | null;
  @IsOptional() @IsString() matchedPersonId?: string | null;
  @IsOptional() @IsNumber() @Min(0) @Max(1) matchConfidence?: number | null;
  @IsOptional() @IsDateString() detectedAt?: string;
}

class ManualCheckInDto {
  @IsString() serviceSessionId!: string;
  @IsString() entranceId!: string;
  @IsEnum(CountCategory) category!: CountCategory;
  @IsOptional() @IsEnum(PersonType) personType?: PersonType;
  @IsOptional() @IsString() personId?: string;
  @IsOptional() @IsString() note?: string;
}

@ApiTags('Counting')
@Controller('counting')
export class CountingController {
  constructor(private readonly counting: CountingService) {}

  /**
   * Ingestion endpoint strictly authenticated by HMAC-SHA256 from the decoupled Python AI Engine.
   */
  @Public()
  @UseGuards(AiHmacGuard)
  @Post('ai-events')
  ingestFromAi(@Body() dto: AiDetectionDto) {
    return this.counting.ingestDetection(dto);
  }

  @ApiBearerAuth()
  @Get('sessions/:id/summary')
  @RequirePermissions('counting:read')
  getSummary(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.counting.getSessionLiveSummary(id, resolveTenantChurchId(user));
  }

  @ApiBearerAuth()
  @Post('manual-checkin')
  @RequirePermissions('counting:override')
  manualCheckIn(@Body() dto: ManualCheckInDto, @CurrentUser() user: AuthenticatedUser) {
    return this.counting.manualCheckIn({
      churchId: resolveTenantChurchId(user),
      ...dto,
      actorId: user.id,
    });
  }
}

@Module({
  controllers: [CountingController],
  providers: [CountingService, CountingGateway],
  exports: [CountingService, CountingGateway],
})
export class CountingModule {}
