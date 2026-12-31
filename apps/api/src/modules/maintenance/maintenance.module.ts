import { Body, Controller, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { EquipmentType, MaintenanceStatus, MaintenanceType } from '@prisma/client';
import { IsDateString, IsEnum, IsOptional, IsString } from 'class-validator';
import { PrismaService } from '../../prisma/prisma.module';
import { AuditService } from '../audit/audit.module';
import { AuthenticatedUser, CurrentUser, RequirePermissions, resolveTenantChurchId } from '../../common/decorators/auth.decorators';

class CreateMaintenanceDto {
  @IsOptional() @IsString() cameraId?: string;
  @IsEnum(EquipmentType) equipmentType!: EquipmentType;
  @IsString() equipmentName!: string;
  @IsEnum(MaintenanceType) maintenanceType!: MaintenanceType;
  @IsString() issueDescription!: string;
  @IsOptional() @IsString() serviceDescription?: string;
  @IsOptional() @IsDateString() nextPreventiveAt?: string;
}

class UpdateMaintenanceDto {
  @IsOptional() @IsEnum(MaintenanceStatus) status?: MaintenanceStatus;
  @IsOptional() @IsString() serviceDescription?: string;
  @IsOptional() @IsDateString() performedAt?: string;
  @IsOptional() @IsDateString() nextPreventiveAt?: string;
}

@Injectable()
export class MaintenanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(churchId: string) {
    return this.prisma.maintenanceRecord.findMany({
      where: { churchId },
      include: {
        camera: { select: { id: true, name: true, status: true } },
        technician: { select: { id: true, fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(churchId: string, dto: CreateMaintenanceDto, actorId: string) {
    const rec = await this.prisma.maintenanceRecord.create({
      data: {
        churchId,
        cameraId: dto.cameraId,
        equipmentType: dto.equipmentType,
        equipmentName: dto.equipmentName,
        maintenanceType: dto.maintenanceType,
        technicianUserId: actorId,
        issueDescription: dto.issueDescription,
        serviceDescription: dto.serviceDescription,
        nextPreventiveAt: dto.nextPreventiveAt ? new Date(dto.nextPreventiveAt) : null,
      },
    });
    await this.audit.log({ churchId, userId: actorId, action: 'MAINTENANCE_CREATED', entityType: 'maintenance_record', entityId: rec.id });
    return rec;
  }

  async update(id: string, churchId: string, dto: UpdateMaintenanceDto, actorId: string) {
    const exists = await this.prisma.maintenanceRecord.findFirst({ where: { id, churchId } });
    if (!exists) throw new NotFoundException('Registro de manutenção não encontrado');
    const updated = await this.prisma.maintenanceRecord.update({
      where: { id },
      data: {
        status: dto.status,
        serviceDescription: dto.serviceDescription,
        performedAt: dto.performedAt ? new Date(dto.performedAt) : dto.status === MaintenanceStatus.COMPLETED ? new Date() : undefined,
        nextPreventiveAt: dto.nextPreventiveAt ? new Date(dto.nextPreventiveAt) : undefined,
      },
    });
    await this.audit.log({ churchId, userId: actorId, action: 'MAINTENANCE_UPDATED', entityType: 'maintenance_record', entityId: id });
    return updated;
  }
}

@ApiTags('Maintenance')
@ApiBearerAuth()
@Controller('maintenance')
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  @Get()
  @RequirePermissions('maintenance:read')
  list(@CurrentUser() user: AuthenticatedUser, @Query('churchId') churchId?: string) {
    return this.maintenance.list(resolveTenantChurchId(user, churchId));
  }

  @Post()
  @RequirePermissions('maintenance:write')
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateMaintenanceDto, @Query('churchId') churchId?: string) {
    return this.maintenance.create(resolveTenantChurchId(user, churchId), dto, user.id);
  }

  @Patch(':id')
  @RequirePermissions('maintenance:write')
  update(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateMaintenanceDto) {
    return this.maintenance.update(id, resolveTenantChurchId(user), dto, user.id);
  }
}

@Module({
  controllers: [MaintenanceController],
  providers: [MaintenanceService],
  exports: [MaintenanceService],
})
export class MaintenanceModule {}
