import { Body, Controller, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CameraProtocol, CameraStatus, Prisma } from '@prisma/client';
import { IsArray, IsEnum, IsInt, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import * as net from 'net';
import { PrismaService } from '../../prisma/prisma.module';
import { EncryptionService } from '../../common/crypto/encryption.service';
import { AuditService } from '../audit/audit.module';
import { AuthenticatedUser, CurrentUser, RequirePermissions, resolveTenantChurchId } from '../../common/decorators/auth.decorators';

class CreateCameraDto {
  @IsString() entranceId!: string;
  @IsString() name!: string;
  @IsString() host!: string;
  @IsInt() @Min(1) @Max(65535) port!: number;
  @IsEnum(CameraProtocol) protocol!: CameraProtocol;
  @IsString() rtspUrl!: string; // Encrypted immediately via AES-256-GCM; NEVER stored or returned plaintext
  @IsOptional() @IsString() resolution?: string;
  @IsOptional() @IsInt() @Min(1) @Max(60) fps?: number;
  @IsOptional() @IsArray() detectionZones?: Record<string, unknown>[];
  @IsOptional() @IsArray() virtualLines?: Record<string, unknown>[];
  @IsOptional() @IsNumber() @Min(0.4) @Max(0.85) childHeightRatio?: number;
}

class UpdateCameraConfigDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() rtspUrl?: string;
  @IsOptional() @IsArray() detectionZones?: Record<string, unknown>[];
  @IsOptional() @IsArray() virtualLines?: Record<string, unknown>[];
  @IsOptional() @IsNumber() @Min(0.4) @Max(0.85) childHeightRatio?: number;
  @IsOptional() @IsEnum(CameraStatus) status?: CameraStatus;
}

@Injectable()
export class CamerasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: EncryptionService,
    private readonly audit: AuditService,
  ) {}

  private sanitizeCamera<T extends { rtspUrlEncrypted?: string }>(cam: T) {
    const { rtspUrlEncrypted: _hidden, ...rest } = cam;
    return { ...rest, rtspConfigured: true };
  }

  async list(churchId: string) {
    const cams = await this.prisma.camera.findMany({
      where: { churchId },
      include: {
        entrance: { select: { id: true, name: true, code: true } },
        healthLogs: { orderBy: { recordedAt: 'desc' }, take: 5 },
      },
      orderBy: { name: 'asc' },
    });
    return cams.map((c) => this.sanitizeCamera(c));
  }

  async create(churchId: string, dto: CreateCameraDto, actorId: string) {
    const entrance = await this.prisma.entrance.findFirst({ where: { id: dto.entranceId, churchId } });
    if (!entrance) throw new NotFoundException('Entrada não encontrada para esta igreja');

    const cam = await this.prisma.camera.create({
      data: {
        churchId,
        entranceId: dto.entranceId,
        name: dto.name,
        host: dto.host,
        port: dto.port,
        protocol: dto.protocol,
        rtspUrlEncrypted: this.encryption.encrypt(dto.rtspUrl),
        resolution: dto.resolution,
        fps: dto.fps ?? 15,
        detectionZones: dto.detectionZones ? (dto.detectionZones as Prisma.InputJsonValue) : Prisma.JsonNull,
        virtualLines: dto.virtualLines ? (dto.virtualLines as Prisma.InputJsonValue) : Prisma.JsonNull,
        childHeightRatio: dto.childHeightRatio ?? 0.68,
        status: CameraStatus.OFFLINE,
      },
    });
    await this.audit.log({ churchId, userId: actorId, action: 'CAMERA_CREATED', entityType: 'camera', entityId: cam.id });
    return this.sanitizeCamera(cam);
  }

  async updateConfig(id: string, churchId: string, dto: UpdateCameraConfigDto, actorId: string) {
    const existing = await this.prisma.camera.findFirst({ where: { id, churchId } });
    if (!existing) throw new NotFoundException('Câmera não encontrada');

    const updated = await this.prisma.camera.update({
      where: { id },
      data: {
        name: dto.name,
        status: dto.status,
        childHeightRatio: dto.childHeightRatio,
        ...(dto.rtspUrl ? { rtspUrlEncrypted: this.encryption.encrypt(dto.rtspUrl) } : {}),
        ...(dto.detectionZones ? { detectionZones: dto.detectionZones as Prisma.InputJsonValue } : {}),
        ...(dto.virtualLines ? { virtualLines: dto.virtualLines as Prisma.InputJsonValue } : {}),
      },
    });
    await this.audit.log({ churchId, userId: actorId, action: 'CAMERA_CONFIG_UPDATED', entityType: 'camera', entityId: id });
    return this.sanitizeCamera(updated);
  }

  /**
   * Tests TCP reachability to the camera IP/port without exposing RTSP credentials.
   */
  async testConnection(id: string, churchId: string) {
    const cam = await this.prisma.camera.findFirst({ where: { id, churchId } });
    if (!cam) throw new NotFoundException('Câmera não encontrada');

    const started = Date.now();
    const reachable = await new Promise<boolean>((resolve) => {
      const socket = new net.Socket();
      socket.setTimeout(2500);
      socket.once('connect', () => {
        socket.destroy();
        resolve(true);
      });
      socket.once('timeout', () => {
        socket.destroy();
        resolve(false);
      });
      socket.once('error', () => {
        socket.destroy();
        resolve(false);
      });
      socket.connect(cam.port, cam.host);
    });
    const latencyMs = Date.now() - started;
    const status = reachable ? CameraStatus.ONLINE : CameraStatus.OFFLINE;

    await this.prisma.$transaction([
      this.prisma.camera.update({
        where: { id },
        data: { status, ...(reachable ? { lastConnectionAt: new Date() } : {}) },
      }),
      this.prisma.cameraHealthLog.create({
        data: {
          churchId,
          cameraId: id,
          status,
          latencyMs: reachable ? latencyMs : null,
          errorMessage: reachable ? null : `TCP ${cam.host}:${cam.port} inacessível`,
        },
      }),
    ]);

    return { cameraId: id, reachable, status, latencyMs };
  }

  async getHealthHistory(id: string, churchId: string) {
    const cam = await this.prisma.camera.findFirst({ where: { id, churchId } });
    if (!cam) throw new NotFoundException('Câmera não encontrada');
    return this.prisma.cameraHealthLog.findMany({
      where: { cameraId: id, churchId },
      orderBy: { recordedAt: 'desc' },
      take: 100,
    });
  }
}

@ApiTags('Cameras')
@ApiBearerAuth()
@Controller('cameras')
export class CamerasController {
  constructor(private readonly cameras: CamerasService) {}

  @Get()
  @RequirePermissions('cameras:read')
  list(@CurrentUser() user: AuthenticatedUser, @Query('churchId') churchId?: string) {
    return this.cameras.list(resolveTenantChurchId(user, churchId));
  }

  @Post()
  @RequirePermissions('cameras:write')
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateCameraDto, @Query('churchId') churchId?: string) {
    return this.cameras.create(resolveTenantChurchId(user, churchId), dto, user.id);
  }

  @Patch(':id')
  @RequirePermissions('cameras:write')
  update(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateCameraConfigDto) {
    return this.cameras.updateConfig(id, resolveTenantChurchId(user), dto, user.id);
  }

  @Post(':id/test-connection')
  @RequirePermissions('cameras:stream_meta')
  testConnection(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.cameras.testConnection(id, resolveTenantChurchId(user));
  }

  @Get(':id/health-logs')
  @RequirePermissions('cameras:read')
  healthLogs(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.cameras.getHealthHistory(id, resolveTenantChurchId(user));
  }
}

@Module({
  controllers: [CamerasController],
  providers: [CamerasService],
  exports: [CamerasService],
})
export class CamerasModule {}
