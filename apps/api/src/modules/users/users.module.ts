import { Body, Controller, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UserStatus } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { IsArray, IsEmail, IsEnum, IsOptional, IsString, MinLength } from 'class-validator';
import { PrismaService } from '../../prisma/prisma.module';
import { AuthenticatedUser, CurrentUser, RequirePermissions, resolveTenantChurchId } from '../../common/decorators/auth.decorators';
import { AuditService } from '../audit/audit.module';

class CreateUserDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(8) password!: string;
  @IsString() fullName!: string;
  @IsOptional() @IsString() phone?: string;
  @IsArray() @IsString({ each: true }) roleCodes!: string[];
}

class UpdateUserStatusDto {
  @IsEnum(UserStatus) status!: UserStatus;
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(churchId: string) {
    return this.prisma.user.findMany({
      where: { churchId },
      select: {
        id: true, email: true, fullName: true, phone: true, status: true, lastLoginAt: true, createdAt: true,
        userRoles: { include: { role: { select: { id: true, code: true, name: true } } } },
      },
      orderBy: { fullName: 'asc' },
    });
  }

  async create(churchId: string, dto: CreateUserDto, actorId: string) {
    const hash = await bcrypt.hash(dto.password, 12);
    const roles = await this.prisma.role.findMany({
      where: { code: { in: dto.roleCodes }, OR: [{ churchId: null }, { churchId }] },
    });
    const user = await this.prisma.user.create({
      data: {
        churchId,
        email: dto.email.toLowerCase().trim(),
        passwordHash: hash,
        fullName: dto.fullName,
        phone: dto.phone,
        userRoles: { create: roles.map((r) => ({ roleId: r.id })) },
      },
      select: { id: true, email: true, fullName: true, status: true, churchId: true },
    });
    await this.audit.log({ churchId, userId: actorId, action: 'USER_CREATED', entityType: 'user', entityId: user.id });
    return user;
  }

  async updateStatus(id: string, churchId: string, dto: UpdateUserStatusDto, actorId: string) {
    const existing = await this.prisma.user.findFirst({ where: { id, churchId } });
    if (!existing) throw new NotFoundException('Usuário não encontrado');
    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({ where: { id }, data: { status: dto.status }, select: { id: true, email: true, fullName: true, status: true } });
      if (dto.status !== UserStatus.ACTIVE) {
        await tx.userSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      return u;
    });
    await this.audit.log({ churchId, userId: actorId, action: 'USER_STATUS_CHANGED', entityType: 'user', entityId: id, metadata: { status: dto.status } });
    return updated;
  }
}

@ApiTags('Users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermissions('users:read')
  list(@CurrentUser() user: AuthenticatedUser, @Query('churchId') churchId?: string) {
    return this.users.list(resolveTenantChurchId(user, churchId));
  }

  @Post()
  @RequirePermissions('users:write')
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateUserDto, @Query('churchId') churchId?: string) {
    return this.users.create(resolveTenantChurchId(user, churchId), dto, user.id);
  }

  @Patch(':id/status')
  @RequirePermissions('users:write')
  updateStatus(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateUserStatusDto) {
    return this.users.updateStatus(id, resolveTenantChurchId(user), dto, user.id);
  }
}

@Module({
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
