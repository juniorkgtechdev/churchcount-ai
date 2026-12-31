import { Body, Controller, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { MemberStatus, PersonType, ScheduleAssignmentStatus, TeamAttendanceStatus } from '@prisma/client';
import { IsArray, IsBoolean, IsEmail, IsEnum, IsOptional, IsString } from 'class-validator';
import { PrismaService } from '../../prisma/prisma.module';
import { AuditService } from '../audit/audit.module';
import { AuthenticatedUser, CurrentUser, RequirePermissions, resolveTenantChurchId } from '../../common/decorators/auth.decorators';

class CreateMusicianDto {
  @IsString() fullName!: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() worshipTeam?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) specialties?: string[];
  @IsOptional() @IsString() primaryInstrumentId?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) secondaryInstrumentIds?: string[];
  @IsOptional() @IsString() availabilityNotes?: string;
}

class ScheduleMusicianDto {
  @IsString() serviceSessionId!: string;
  @IsString() musicianId!: string;
  @IsOptional() @IsString() instrumentId?: string;
  @IsOptional() @IsBoolean() isWorshipLeader?: boolean;
  @IsOptional() @IsString() notes?: string;
}

class RespondMusicianScheduleDto {
  @IsEnum(ScheduleAssignmentStatus) status!: ScheduleAssignmentStatus;
  @IsOptional() @IsString() declinedReason?: string;
}

class SubstituteMusicianDto {
  @IsString() substituteMusicianId!: string;
  @IsOptional() @IsString() reason?: string;
}

/**
 * Completely independent Musicians Module (separated from Counting module).
 * Being scheduled does NOT automatically mark attendance as present.
 */
@Injectable()
export class MusiciansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  listInstruments(churchId: string) {
    return this.prisma.instrument.findMany({ where: { churchId, isActive: true }, orderBy: { name: 'asc' } });
  }

  list(churchId: string) {
    return this.prisma.musician.findMany({
      where: { churchId },
      include: {
        instruments: { include: { instrument: true } },
        schedules: {
          include: {
            serviceSession: { select: { id: true, title: true, serviceDate: true, status: true } },
            instrument: true,
          },
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
      orderBy: { fullName: 'asc' },
    });
  }

  async create(churchId: string, dto: CreateMusicianDto, actorId: string) {
    const musician = await this.prisma.musician.create({
      data: {
        churchId,
        fullName: dto.fullName,
        email: dto.email,
        phone: dto.phone,
        worshipTeam: dto.worshipTeam,
        specialties: dto.specialties ?? [],
        availabilityNotes: dto.availabilityNotes,
        status: MemberStatus.ACTIVE,
        instruments: {
          create: [
            ...(dto.primaryInstrumentId ? [{ instrumentId: dto.primaryInstrumentId, isPrimary: true }] : []),
            ...(dto.secondaryInstrumentIds ?? [])
              .filter((id) => id !== dto.primaryInstrumentId)
              .map((instrumentId) => ({ instrumentId, isPrimary: false })),
          ],
        },
      },
      include: { instruments: { include: { instrument: true } } },
    });
    await this.audit.log({ churchId, userId: actorId, action: 'MUSICIAN_CREATED', entityType: 'musician', entityId: musician.id });
    return musician;
  }

  listSchedules(churchId: string, serviceSessionId?: string) {
    return this.prisma.musicianSchedule.findMany({
      where: { churchId, ...(serviceSessionId ? { serviceSessionId } : {}) },
      include: {
        musician: { select: { id: true, fullName: true, phone: true, worshipTeam: true } },
        instrument: true,
        serviceSession: { select: { id: true, title: true, serviceDate: true, scheduledStartAt: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async mySchedules(userId: string, churchId: string) {
    const musician = await this.prisma.musician.findFirst({ where: { userId, churchId } });
    if (!musician) return [];
    return this.listSchedules(churchId).then((list) => list.filter((s) => s.musicianId === musician.id));
  }

  async assignToSession(churchId: string, dto: ScheduleMusicianDto, actorId: string) {
    const [session, musician] = await Promise.all([
      this.prisma.serviceSession.findFirst({ where: { id: dto.serviceSessionId, churchId } }),
      this.prisma.musician.findFirst({ where: { id: dto.musicianId, churchId } }),
    ]);
    if (!session) throw new NotFoundException('Sessão não encontrada');
    if (!musician) throw new NotFoundException('Músico não encontrado');

    // Scheduled != Present! Initial status is INVITED / SCHEDULED until confirmed or validated.
    const schedule = await this.prisma.$transaction(async (tx) => {
      const s = await tx.musicianSchedule.upsert({
        where: { serviceSessionId_musicianId: { serviceSessionId: dto.serviceSessionId, musicianId: dto.musicianId } },
        update: { instrumentId: dto.instrumentId, isWorshipLeader: dto.isWorshipLeader ?? false, notes: dto.notes, status: ScheduleAssignmentStatus.INVITED },
        create: {
          churchId,
          serviceSessionId: dto.serviceSessionId,
          musicianId: dto.musicianId,
          instrumentId: dto.instrumentId,
          isWorshipLeader: dto.isWorshipLeader ?? false,
          status: ScheduleAssignmentStatus.INVITED,
          notes: dto.notes,
        },
        include: { musician: true, instrument: true },
      });
      await tx.teamAttendance.upsert({
        where: { serviceSessionId_personType_personId: { serviceSessionId: dto.serviceSessionId, personType: PersonType.MUSICIAN, personId: dto.musicianId } },
        update: { status: TeamAttendanceStatus.SCHEDULED },
        create: { churchId, serviceSessionId: dto.serviceSessionId, personType: PersonType.MUSICIAN, personId: dto.musicianId, status: TeamAttendanceStatus.SCHEDULED },
      });
      return s;
    });
    await this.audit.log({ churchId, userId: actorId, action: 'MUSICIAN_SCHEDULED', entityType: 'musician_schedule', entityId: schedule.id });
    return schedule;
  }

  async respondSchedule(scheduleId: string, churchId: string, dto: RespondMusicianScheduleDto, user: AuthenticatedUser) {
    const existing = await this.prisma.musicianSchedule.findFirst({
      where: { id: scheduleId, churchId },
      include: { musician: true },
    });
    if (!existing) throw new NotFoundException('Escala não encontrada');

    // Musicians without write permission can only respond to their own schedules
    const canManageAll = user.permissions.includes('musicians:write') || user.roles.includes('SUPER_ADMIN');
    if (!canManageAll && existing.musician.userId !== user.id) {
      throw new NotFoundException('Escala não pertence ao músico autenticado');
    }

    const attStatus =
      dto.status === ScheduleAssignmentStatus.CONFIRMED
        ? TeamAttendanceStatus.CONFIRMED
        : dto.status === ScheduleAssignmentStatus.DECLINED
          ? TeamAttendanceStatus.DECLINED
          : TeamAttendanceStatus.SCHEDULED;

    const updated = await this.prisma.$transaction(async (tx) => {
      const s = await tx.musicianSchedule.update({
        where: { id: scheduleId },
        data: {
          status: dto.status,
          declinedReason: dto.declinedReason,
          ...(dto.status === ScheduleAssignmentStatus.CONFIRMED ? { confirmedAt: new Date() } : {}),
        },
      });
      await tx.teamAttendance.upsert({
        where: { serviceSessionId_personType_personId: { serviceSessionId: existing.serviceSessionId, personType: PersonType.MUSICIAN, personId: existing.musicianId } },
        update: { status: attStatus, ...(attStatus === TeamAttendanceStatus.CONFIRMED ? { checkedInAt: new Date(), validatedBy: 'APP_CONFIRM' } : {}) },
        create: {
          churchId,
          serviceSessionId: existing.serviceSessionId,
          personType: PersonType.MUSICIAN,
          personId: existing.musicianId,
          status: attStatus,
          ...(attStatus === TeamAttendanceStatus.CONFIRMED ? { checkedInAt: new Date(), validatedBy: 'APP_CONFIRM' } : {}),
        },
      });
      return s;
    });
    await this.audit.log({ churchId, userId: user.id, action: 'MUSICIAN_SCHEDULE_RESPONDED', entityType: 'musician_schedule', entityId: scheduleId, metadata: { status: dto.status } });
    return updated;
  }

  async substitute(scheduleId: string, churchId: string, dto: SubstituteMusicianDto, actorId: string) {
    const existing = await this.prisma.musicianSchedule.findFirst({ where: { id: scheduleId, churchId } });
    if (!existing) throw new NotFoundException('Escala não encontrada');

    const res = await this.prisma.$transaction(async (tx) => {
      const oldSched = await tx.musicianSchedule.update({
        where: { id: scheduleId },
        data: { status: ScheduleAssignmentStatus.SUBSTITUTED, substitutedById: dto.substituteMusicianId, declinedReason: dto.reason },
      });
      await tx.teamAttendance.updateMany({
        where: { serviceSessionId: existing.serviceSessionId, personType: PersonType.MUSICIAN, personId: existing.musicianId },
        data: { status: TeamAttendanceStatus.SUBSTITUTED },
      });
      const newSched = await tx.musicianSchedule.upsert({
        where: { serviceSessionId_musicianId: { serviceSessionId: existing.serviceSessionId, musicianId: dto.substituteMusicianId } },
        update: { instrumentId: existing.instrumentId, isWorshipLeader: existing.isWorshipLeader, status: ScheduleAssignmentStatus.INVITED },
        create: {
          churchId,
          serviceSessionId: existing.serviceSessionId,
          musicianId: dto.substituteMusicianId,
          instrumentId: existing.instrumentId,
          isWorshipLeader: existing.isWorshipLeader,
          status: ScheduleAssignmentStatus.INVITED,
          notes: `Substituindo escala ${scheduleId}`,
        },
      });
      await tx.teamAttendance.upsert({
        where: { serviceSessionId_personType_personId: { serviceSessionId: existing.serviceSessionId, personType: PersonType.MUSICIAN, personId: dto.substituteMusicianId } },
        update: { status: TeamAttendanceStatus.SCHEDULED },
        create: { churchId, serviceSessionId: existing.serviceSessionId, personType: PersonType.MUSICIAN, personId: dto.substituteMusicianId, status: TeamAttendanceStatus.SCHEDULED },
      });
      return { replaced: oldSched, replacement: newSched };
    });

    await this.audit.log({ churchId, userId: actorId, action: 'MUSICIAN_SUBSTITUTED', entityType: 'musician_schedule', entityId: scheduleId });
    return res;
  }
}

@ApiTags('Musicians')
@ApiBearerAuth()
@Controller('musicians')
export class MusiciansController {
  constructor(private readonly musicians: MusiciansService) {}

  @Get('instruments')
  @RequirePermissions('musicians:read')
  instruments(@CurrentUser() user: AuthenticatedUser, @Query('churchId') churchId?: string) {
    return this.musicians.listInstruments(resolveTenantChurchId(user, churchId));
  }

  @Get()
  @RequirePermissions('musicians:read')
  list(@CurrentUser() user: AuthenticatedUser, @Query('churchId') churchId?: string) {
    return this.musicians.list(resolveTenantChurchId(user, churchId));
  }

  @Post()
  @RequirePermissions('musicians:write')
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateMusicianDto, @Query('churchId') churchId?: string) {
    return this.musicians.create(resolveTenantChurchId(user, churchId), dto, user.id);
  }

  @Get('schedules')
  @RequirePermissions('musicians:read')
  schedules(@CurrentUser() user: AuthenticatedUser, @Query('serviceSessionId') serviceSessionId?: string, @Query('churchId') churchId?: string) {
    return this.musicians.listSchedules(resolveTenantChurchId(user, churchId), serviceSessionId);
  }

  @Get('my-schedules')
  @RequirePermissions('musicians:self_respond')
  mySchedules(@CurrentUser() user: AuthenticatedUser) {
    return this.musicians.mySchedules(user.id, resolveTenantChurchId(user));
  }

  @Post('schedules')
  @RequirePermissions('musicians:write')
  assign(@CurrentUser() user: AuthenticatedUser, @Body() dto: ScheduleMusicianDto) {
    return this.musicians.assignToSession(resolveTenantChurchId(user), dto, user.id);
  }

  @Patch('schedules/:id/respond')
  @RequirePermissions('musicians:self_respond')
  respond(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Body() dto: RespondMusicianScheduleDto) {
    return this.musicians.respondSchedule(id, resolveTenantChurchId(user), dto, user);
  }

  @Post('schedules/:id/substitute')
  @RequirePermissions('musicians:write')
  substitute(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Body() dto: SubstituteMusicianDto) {
    return this.musicians.substitute(id, resolveTenantChurchId(user), dto, user.id);
  }
}

@Module({
  controllers: [MusiciansController],
  providers: [MusiciansService],
  exports: [MusiciansService],
})
export class MusiciansModule {}
