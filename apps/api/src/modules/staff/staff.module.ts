import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ConsentStatus, LegalBasis, MemberStatus, PersonType, ScheduleAssignmentStatus, TeamAttendanceStatus } from '@prisma/client';
import { IsArray, IsBoolean, IsEmail, IsEnum, IsNumber, IsOptional, IsString } from 'class-validator';
import { PrismaService } from '../../prisma/prisma.module';
import { EncryptionService } from '../../common/crypto/encryption.service';
import { AuditService } from '../audit/audit.module';
import { AuthenticatedUser, CurrentUser, RequirePermissions, resolveTenantChurchId } from '../../common/decorators/auth.decorators';

class CreateStaffDto {
  @IsString() fullName!: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() phone?: string;
  @IsString() department!: string;
  @IsString() roleTitle!: string;
  @IsOptional() @IsString() teamName?: string;
}

class ScheduleStaffDto {
  @IsString() serviceSessionId!: string;
  @IsString() staffMemberId!: string;
  @IsOptional() @IsString() assignedRole?: string;
  @IsOptional() @IsBoolean() autoConfirm?: boolean;
}

class RespondScheduleDto {
  @IsEnum(ScheduleAssignmentStatus) status!: ScheduleAssignmentStatus;
  @IsOptional() @IsString() notes?: string;
}

class EnrollBiometricDto {
  @IsString() modelVersion!: string;
  @IsArray() @IsNumber({}, { each: true }) embedding!: number[];
  @IsEnum(LegalBasis) legalBasis!: LegalBasis;
  @IsString() purpose!: string;
  @IsOptional() @IsString() evidenceRef?: string;
}

@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: EncryptionService,
    private readonly audit: AuditService,
  ) {}

  list(churchId: string) {
    return this.prisma.staffMember.findMany({
      where: { churchId },
      include: {
        schedules: {
          include: { serviceSession: { select: { id: true, title: true, serviceDate: true, status: true } } },
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
      orderBy: { fullName: 'asc' },
    });
  }

  async create(churchId: string, dto: CreateStaffDto, actorId: string) {
    const staff = await this.prisma.staffMember.create({ data: { churchId, ...dto } });
    await this.audit.log({ churchId, userId: actorId, action: 'STAFF_CREATED', entityType: 'staff_member', entityId: staff.id });
    return staff;
  }

  async updateStatus(id: string, churchId: string, status: MemberStatus, actorId: string) {
    const exists = await this.prisma.staffMember.findFirst({ where: { id, churchId } });
    if (!exists) throw new NotFoundException('Membro de staff não encontrado');
    const updated = await this.prisma.staffMember.update({ where: { id }, data: { status } });
    await this.audit.log({ churchId, userId: actorId, action: 'STAFF_STATUS_UPDATED', entityType: 'staff_member', entityId: id, metadata: { status } });
    return updated;
  }

  async assignToSession(churchId: string, dto: ScheduleStaffDto, actorId: string) {
    const [session, staff] = await Promise.all([
      this.prisma.serviceSession.findFirst({ where: { id: dto.serviceSessionId, churchId } }),
      this.prisma.staffMember.findFirst({ where: { id: dto.staffMemberId, churchId } }),
    ]);
    if (!session) throw new NotFoundException('Sessão não encontrada');
    if (!staff) throw new NotFoundException('Membro de staff não encontrado');

    const scheduleStatus = dto.autoConfirm ? ScheduleAssignmentStatus.CONFIRMED : ScheduleAssignmentStatus.INVITED;
    const attendanceStatus = dto.autoConfirm ? TeamAttendanceStatus.CONFIRMED : TeamAttendanceStatus.SCHEDULED;

    const schedule = await this.prisma.$transaction(async (tx) => {
      const s = await tx.staffSchedule.upsert({
        where: { serviceSessionId_staffMemberId: { serviceSessionId: dto.serviceSessionId, staffMemberId: dto.staffMemberId } },
        update: { assignedRole: dto.assignedRole, status: scheduleStatus, ...(dto.autoConfirm ? { confirmedAt: new Date() } : {}) },
        create: {
          churchId,
          serviceSessionId: dto.serviceSessionId,
          staffMemberId: dto.staffMemberId,
          assignedRole: dto.assignedRole,
          status: scheduleStatus,
          ...(dto.autoConfirm ? { confirmedAt: new Date() } : {}),
        },
      });
      await tx.teamAttendance.upsert({
        where: { serviceSessionId_personType_personId: { serviceSessionId: dto.serviceSessionId, personType: PersonType.STAFF, personId: dto.staffMemberId } },
        update: { status: attendanceStatus, ...(dto.autoConfirm ? { checkedInAt: new Date(), validatedBy: 'MANUAL_CHECKIN' } : {}) },
        create: {
          churchId,
          serviceSessionId: dto.serviceSessionId,
          personType: PersonType.STAFF,
          personId: dto.staffMemberId,
          status: attendanceStatus,
          ...(dto.autoConfirm ? { checkedInAt: new Date(), validatedBy: 'MANUAL_CHECKIN' } : {}),
        },
      });
      return s;
    });

    await this.audit.log({ churchId, userId: actorId, action: 'STAFF_SCHEDULED', entityType: 'staff_schedule', entityId: schedule.id });
    return schedule;
  }

  async respondSchedule(scheduleId: string, churchId: string, dto: RespondScheduleDto, actorId: string) {
    const existing = await this.prisma.staffSchedule.findFirst({ where: { id: scheduleId, churchId } });
    if (!existing) throw new NotFoundException('Escala de staff não encontrada');

    const attStatus =
      dto.status === ScheduleAssignmentStatus.CONFIRMED
        ? TeamAttendanceStatus.CONFIRMED
        : dto.status === ScheduleAssignmentStatus.DECLINED
          ? TeamAttendanceStatus.DECLINED
          : TeamAttendanceStatus.SCHEDULED;

    const updated = await this.prisma.$transaction(async (tx) => {
      const s = await tx.staffSchedule.update({
        where: { id: scheduleId },
        data: { status: dto.status, notes: dto.notes, ...(dto.status === ScheduleAssignmentStatus.CONFIRMED ? { confirmedAt: new Date() } : {}) },
      });
      await tx.teamAttendance.upsert({
        where: { serviceSessionId_personType_personId: { serviceSessionId: existing.serviceSessionId, personType: PersonType.STAFF, personId: existing.staffMemberId } },
        update: { status: attStatus, ...(attStatus === TeamAttendanceStatus.CONFIRMED ? { checkedInAt: new Date(), validatedBy: 'APP_CONFIRM' } : {}) },
        create: {
          churchId,
          serviceSessionId: existing.serviceSessionId,
          personType: PersonType.STAFF,
          personId: existing.staffMemberId,
          status: attStatus,
          ...(attStatus === TeamAttendanceStatus.CONFIRMED ? { checkedInAt: new Date(), validatedBy: 'APP_CONFIRM' } : {}),
        },
      });
      return s;
    });
    await this.audit.log({ churchId, userId: actorId, action: 'STAFF_SCHEDULE_RESPONDED', entityType: 'staff_schedule', entityId: scheduleId, metadata: { status: dto.status } });
    return updated;
  }

  /**
   * LGPD-compliant biometric enrollment for authorized staff ONLY (never visitors).
   * Requires explicit PrivacyConsent + AES-256-GCM encryption in segregated table.
   */
  async enrollBiometric(staffId: string, churchId: string, dto: EnrollBiometricDto, actorId: string) {
    const staff = await this.prisma.staffMember.findFirst({ where: { id: staffId, churchId } });
    if (!staff) throw new NotFoundException('Membro de staff não encontrado');
    if (dto.embedding.length < 8) throw new BadRequestException('Embedding biométrico inválido');

    const result = await this.prisma.$transaction(async (tx) => {
      const consent = await tx.privacyConsent.create({
        data: {
          churchId,
          personType: PersonType.STAFF,
          personId: staffId,
          purpose: dto.purpose,
          legalBasis: dto.legalBasis,
          evidenceRef: dto.evidenceRef,
          status: ConsentStatus.GRANTED,
        },
      });
      const template = await tx.biometricTemplate.create({
        data: {
          churchId,
          personType: PersonType.STAFF,
          personId: staffId,
          consentId: consent.id,
          modelVersion: dto.modelVersion,
          encryptedTemplate: this.encryption.encrypt(JSON.stringify(dto.embedding)),
        },
        select: { id: true, modelVersion: true, isActive: true, createdAt: true },
      });
      await tx.staffMember.update({ where: { id: staffId }, data: { biometricAuthorized: true } });
      return { consentId: consent.id, template };
    });

    await this.audit.log({ churchId, userId: actorId, action: 'BIOMETRIC_ENROLLED_STAFF', entityType: 'staff_member', entityId: staffId });
    return result;
  }

  /**
   * LGPD right of revocation & erasure for staff biometric data.
   */
  async revokeBiometric(staffId: string, churchId: string, actorId: string) {
    const staff = await this.prisma.staffMember.findFirst({ where: { id: staffId, churchId } });
    if (!staff) throw new NotFoundException('Membro de staff não encontrado');

    await this.prisma.$transaction([
      this.prisma.biometricTemplate.updateMany({
        where: { churchId, personType: PersonType.STAFF, personId: staffId, isActive: true },
        data: { isActive: false, revokedAt: new Date() },
      }),
      this.prisma.privacyConsent.updateMany({
        where: { churchId, personType: PersonType.STAFF, personId: staffId, status: ConsentStatus.GRANTED },
        data: { status: ConsentStatus.REVOKED, revokedAt: new Date() },
      }),
      this.prisma.staffMember.update({ where: { id: staffId }, data: { biometricAuthorized: false } }),
    ]);

    await this.audit.log({ churchId, userId: actorId, action: 'BIOMETRIC_REVOKED_STAFF', entityType: 'staff_member', entityId: staffId });
    return { success: true };
  }
}

@ApiTags('Staff')
@ApiBearerAuth()
@Controller('staff')
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get()
  @RequirePermissions('staff:read')
  list(@CurrentUser() user: AuthenticatedUser, @Query('churchId') churchId?: string) {
    return this.staff.list(resolveTenantChurchId(user, churchId));
  }

  @Post()
  @RequirePermissions('staff:write')
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateStaffDto, @Query('churchId') churchId?: string) {
    return this.staff.create(resolveTenantChurchId(user, churchId), dto, user.id);
  }

  @Patch(':id/status')
  @RequirePermissions('staff:write')
  updateStatus(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Body('status') status: MemberStatus) {
    return this.staff.updateStatus(id, resolveTenantChurchId(user), status, user.id);
  }

  @Post('schedules')
  @RequirePermissions('staff:write')
  assign(@CurrentUser() user: AuthenticatedUser, @Body() dto: ScheduleStaffDto) {
    return this.staff.assignToSession(resolveTenantChurchId(user), dto, user.id);
  }

  @Patch('schedules/:id/respond')
  @RequirePermissions('staff:write')
  respond(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Body() dto: RespondScheduleDto) {
    return this.staff.respondSchedule(id, resolveTenantChurchId(user), dto, user.id);
  }

  @Post(':id/biometrics')
  @RequirePermissions('biometrics:manage')
  enrollBiometric(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Body() dto: EnrollBiometricDto) {
    return this.staff.enrollBiometric(id, resolveTenantChurchId(user), dto, user.id);
  }

  @Delete(':id/biometrics')
  @RequirePermissions('biometrics:manage')
  revokeBiometric(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.staff.revokeBiometric(id, resolveTenantChurchId(user), user.id);
  }
}

@Module({
  controllers: [StaffController],
  providers: [StaffService],
  exports: [StaffService],
})
export class StaffModule {}
