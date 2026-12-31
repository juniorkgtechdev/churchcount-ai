import { BadRequestException, Body, Controller, Get, Injectable, Logger, Module, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ServiceSessionStatus } from '@prisma/client';
import { IsArray, IsBoolean, IsDateString, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { PrismaService } from '../../prisma/prisma.module';
import { RedisService } from '../../redis/redis.module';
import { AuditService } from '../audit/audit.module';
import { AuthenticatedUser, CurrentUser, RequirePermissions, resolveTenantChurchId } from '../../common/decorators/auth.decorators';

class CreateServiceDto {
  @IsString() name!: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsBoolean() isSpecial?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(6) dayOfWeek?: number;
  @IsOptional() @IsString() startTime?: string; // "08:30"
  @IsOptional() @IsString() endTime?: string;   // "10:30"
  @IsOptional() @IsInt() @Min(5) @Max(180) countOpenBeforeMin?: number;
  @IsOptional() @IsInt() @Min(5) @Max(180) countCloseAfterMin?: number;
}

class CreateSessionDto {
  @IsString() serviceId!: string;
  @IsString() title!: string;
  @IsDateString() scheduledStartAt!: string;
  @IsDateString() scheduledEndAt!: string;
  @IsOptional() @IsDateString() countWindowStartAt?: string;
  @IsOptional() @IsDateString() countWindowEndAt?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) entranceIds?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) cameraIds?: string[];
}

class TransitionSessionDto {
  @IsString() action!: 'OPEN' | 'CLOSE' | 'CANCEL';
  @IsOptional() @IsString() notes?: string;
}

@Injectable()
export class ServicesService {
  private readonly logger = new Logger(ServicesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
  ) {}

  listServices(churchId: string) {
    return this.prisma.service.findMany({
      where: { churchId },
      include: { schedules: true },
      orderBy: { name: 'asc' },
    });
  }

  async createService(churchId: string, dto: CreateServiceDto, actorId: string) {
    const svc = await this.prisma.service.create({
      data: {
        churchId,
        name: dto.name,
        description: dto.description,
        isSpecial: dto.isSpecial ?? false,
        ...(dto.dayOfWeek !== undefined && dto.startTime && dto.endTime
          ? {
              schedules: {
                create: {
                  churchId,
                  dayOfWeek: dto.dayOfWeek,
                  startTime: dto.startTime,
                  endTime: dto.endTime,
                  countOpenBeforeMin: dto.countOpenBeforeMin ?? 45,
                  countCloseAfterMin: dto.countCloseAfterMin ?? 30,
                },
              },
            }
          : {}),
      },
      include: { schedules: true },
    });
    await this.audit.log({ churchId, userId: actorId, action: 'SERVICE_CREATED', entityType: 'service', entityId: svc.id });
    return svc;
  }

  listSessions(churchId: string, status?: ServiceSessionStatus) {
    return this.prisma.serviceSession.findMany({
      where: { churchId, ...(status ? { status } : {}) },
      include: {
        service: { select: { id: true, name: true, isSpecial: true } },
        entrances: { include: { entrance: { select: { id: true, name: true, code: true } } } },
        cameras: { include: { camera: { select: { id: true, name: true, status: true } } } },
        _count: { select: { staffSchedules: true, musicianSchedules: true, countEvents: true } },
      },
      orderBy: { scheduledStartAt: 'desc' },
    });
  }

  async getSession(id: string, churchId: string) {
    const session = await this.prisma.serviceSession.findFirst({
      where: { id, churchId },
      include: {
        service: true,
        entrances: { include: { entrance: true } },
        cameras: { include: { camera: { select: { id: true, name: true, status: true, entranceId: true } } } },
        staffSchedules: { include: { staffMember: true } },
        musicianSchedules: { include: { musician: true, instrument: true } },
        teamAttendances: true,
      },
    });
    if (!session) throw new NotFoundException('Sessão de culto não encontrada');
    return session;
  }

  async createSession(churchId: string, dto: CreateSessionDto, actorId: string) {
    const start = new Date(dto.scheduledStartAt);
    const end = new Date(dto.scheduledEndAt);
    if (end <= start) throw new BadRequestException('Horário de encerramento deve ser posterior ao início');

    const svc = await this.prisma.service.findFirst({ where: { id: dto.serviceId, churchId } });
    if (!svc) throw new NotFoundException('Culto não encontrado');

    const dateOnly = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
    const countWindowStartAt = dto.countWindowStartAt ? new Date(dto.countWindowStartAt) : new Date(start.getTime() - 45 * 60_000);
    const countWindowEndAt = dto.countWindowEndAt ? new Date(dto.countWindowEndAt) : new Date(end.getTime() + 30 * 60_000);

    // Default to all active church entrances/cameras if not specified
    const entranceIds = dto.entranceIds?.length
      ? dto.entranceIds
      : (await this.prisma.entrance.findMany({ where: { churchId, isActive: true }, select: { id: true } })).map((e) => e.id);
    const cameraIds = dto.cameraIds?.length
      ? dto.cameraIds
      : (await this.prisma.camera.findMany({ where: { churchId, isActive: true }, select: { id: true } })).map((c) => c.id);

    const session = await this.prisma.serviceSession.create({
      data: {
        churchId,
        serviceId: dto.serviceId,
        title: dto.title,
        serviceDate: dateOnly,
        scheduledStartAt: start,
        scheduledEndAt: end,
        countWindowStartAt,
        countWindowEndAt,
        status: ServiceSessionStatus.SCHEDULED,
        entrances: { create: entranceIds.map((entranceId) => ({ entranceId })) },
        cameras: { create: cameraIds.map((cameraId) => ({ cameraId })) },
      },
      include: { entrances: true, cameras: true },
    });
    await this.audit.log({ churchId, userId: actorId, action: 'SERVICE_SESSION_CREATED', entityType: 'service_session', entityId: session.id });
    return session;
  }

  async transitionSession(id: string, churchId: string, dto: TransitionSessionDto, actorId: string) {
    const session = await this.prisma.serviceSession.findFirst({ where: { id, churchId } });
    if (!session) throw new NotFoundException('Sessão de culto não encontrada');

    let nextStatus: ServiceSessionStatus = session.status;
    const data: Record<string, unknown> = { manualOverride: true, notes: dto.notes ?? session.notes };

    if (dto.action === 'OPEN') {
      if (session.status === ServiceSessionStatus.CANCELLED) {
        throw new BadRequestException('Sessão cancelada não pode ser aberta');
      }
      nextStatus = ServiceSessionStatus.IN_PROGRESS;
      data.actualOpenedAt = new Date();
    } else if (dto.action === 'CLOSE') {
      nextStatus = ServiceSessionStatus.CLOSED;
      data.actualClosedAt = new Date();
      // LGPD: Purge ephemeral anonymous visitor ReID embeddings on session close
      const purged = await this.redis.purgeSessionReidData(id);
      this.logger.log(`Purged ${purged} ephemeral ReID keys for closed session ${id}`);
    } else if (dto.action === 'CANCEL') {
      nextStatus = ServiceSessionStatus.CANCELLED;
      await this.redis.purgeSessionReidData(id);
    }

    const updated = await this.prisma.serviceSession.update({
      where: { id },
      data: { ...data, status: nextStatus },
    });
    await this.audit.log({
      churchId,
      userId: actorId,
      action: `SERVICE_SESSION_${dto.action}`,
      entityType: 'service_session',
      entityId: id,
    });
    return updated;
  }

  /**
   * Automatic session lifecycle scheduler:
   * - SCHEDULED -> AWAITING_OPEN (15 min before count window)
   * - SCHEDULED / AWAITING_OPEN -> IN_PROGRESS (when count window starts)
   * - IN_PROGRESS -> CLOSED (when count window ends, unless manual override)
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async syncSessionLifecycle() {
    const now = new Date();
    const awaitingCutoff = new Date(now.getTime() + 15 * 60_000);

    await this.prisma.serviceSession.updateMany({
      where: {
        status: ServiceSessionStatus.SCHEDULED,
        manualOverride: false,
        countWindowStartAt: { lte: awaitingCutoff, gt: now },
      },
      data: { status: ServiceSessionStatus.AWAITING_OPEN },
    });

    await this.prisma.serviceSession.updateMany({
      where: {
        status: { in: [ServiceSessionStatus.SCHEDULED, ServiceSessionStatus.AWAITING_OPEN] },
        manualOverride: false,
        countWindowStartAt: { lte: now },
        countWindowEndAt: { gt: now },
      },
      data: { status: ServiceSessionStatus.IN_PROGRESS, actualOpenedAt: now },
    });

    const toClose = await this.prisma.serviceSession.findMany({
      where: {
        status: ServiceSessionStatus.IN_PROGRESS,
        manualOverride: false,
        countWindowEndAt: { lte: now },
      },
      select: { id: true },
    });

    for (const s of toClose) {
      await this.prisma.serviceSession.update({
        where: { id: s.id },
        data: { status: ServiceSessionStatus.CLOSED, actualClosedAt: now },
      });
      await this.redis.purgeSessionReidData(s.id);
    }
  }
}

@ApiTags('Services & Sessions')
@ApiBearerAuth()
@Controller('services')
export class ServicesController {
  constructor(private readonly services: ServicesService) {}

  @Get()
  @RequirePermissions('services:read')
  list(@CurrentUser() user: AuthenticatedUser, @Query('churchId') churchId?: string) {
    return this.services.listServices(resolveTenantChurchId(user, churchId));
  }

  @Post()
  @RequirePermissions('services:write')
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateServiceDto, @Query('churchId') churchId?: string) {
    return this.services.createService(resolveTenantChurchId(user, churchId), dto, user.id);
  }

  @Get('sessions')
  @RequirePermissions('services:read')
  listSessions(
    @CurrentUser() user: AuthenticatedUser,
    @Query('status') status?: ServiceSessionStatus,
    @Query('churchId') churchId?: string,
  ) {
    return this.services.listSessions(resolveTenantChurchId(user, churchId), status);
  }

  @Get('sessions/:id')
  @RequirePermissions('services:read')
  getSession(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.services.getSession(id, resolveTenantChurchId(user));
  }

  @Post('sessions')
  @RequirePermissions('services:write')
  createSession(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateSessionDto, @Query('churchId') churchId?: string) {
    return this.services.createSession(resolveTenantChurchId(user, churchId), dto, user.id);
  }

  @Patch('sessions/:id/transition')
  @RequirePermissions('services:session_control')
  transition(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Body() dto: TransitionSessionDto) {
    return this.services.transitionSession(id, resolveTenantChurchId(user), dto, user.id);
  }
}

@Module({
  controllers: [ServicesController],
  providers: [ServicesService],
  exports: [ServicesService],
})
export class ServicesModule {}
