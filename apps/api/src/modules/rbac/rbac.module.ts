import { Body, Controller, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsArray, IsOptional, IsString } from 'class-validator';
import { PrismaService } from '../../prisma/prisma.module';
import { AuthenticatedUser, CurrentUser, RequirePermissions, resolveTenantChurchId } from '../../common/decorators/auth.decorators';
import { AuditService } from '../audit/audit.module';

class CreateRoleDto {
  @IsString() code!: string;
  @IsString() name!: string;
  @IsOptional() @IsString() description?: string;
  @IsArray() @IsString({ each: true }) permissionCodes!: string[];
}

class UpdateRolePermissionsDto {
  @IsArray() @IsString({ each: true }) permissionCodes!: string[];
}

@Injectable()
export class RbacService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  listPermissions() {
    return this.prisma.permission.findMany({ orderBy: [{ module: 'asc' }, { code: 'asc' }] });
  }

  listRoles(churchId: string) {
    return this.prisma.role.findMany({
      where: { OR: [{ churchId: null }, { churchId }] },
      include: { rolePermissions: { include: { permission: true } } },
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
    });
  }

  async createCustomRole(churchId: string, dto: CreateRoleDto, actorId: string) {
    const perms = await this.prisma.permission.findMany({ where: { code: { in: dto.permissionCodes } } });
    const role = await this.prisma.role.create({
      data: {
        churchId,
        code: dto.code.toUpperCase().replace(/[^A-Z0-9_]/g, '_'),
        name: dto.name,
        description: dto.description,
        isSystem: false,
        rolePermissions: { create: perms.map((p) => ({ permissionId: p.id })) },
      },
      include: { rolePermissions: { include: { permission: true } } },
    });
    await this.audit.log({ churchId, userId: actorId, action: 'ROLE_CREATED', entityType: 'role', entityId: role.id });
    return role;
  }

  async updateRolePermissions(roleId: string, churchId: string, dto: UpdateRolePermissionsDto, actorId: string) {
    const role = await this.prisma.role.findFirst({ where: { id: roleId, churchId, isSystem: false } });
    if (!role) throw new NotFoundException('Perfil customizado não encontrado neste tenant');
    const perms = await this.prisma.permission.findMany({ where: { code: { in: dto.permissionCodes } } });
    await this.prisma.$transaction([
      this.prisma.rolePermission.deleteMany({ where: { roleId } }),
      this.prisma.rolePermission.createMany({ data: perms.map((p) => ({ roleId, permissionId: p.id })) }),
    ]);
    await this.audit.log({ churchId, userId: actorId, action: 'ROLE_PERMISSIONS_UPDATED', entityType: 'role', entityId: roleId });
    return this.prisma.role.findUnique({ where: { id: roleId }, include: { rolePermissions: { include: { permission: true } } } });
  }
}

@ApiTags('RBAC')
@ApiBearerAuth()
@Controller('rbac')
export class RbacController {
  constructor(private readonly rbac: RbacService) {}

  @Get('permissions')
  @RequirePermissions('roles:read')
  listPermissions() {
    return this.rbac.listPermissions();
  }

  @Get('roles')
  @RequirePermissions('roles:read')
  listRoles(@CurrentUser() user: AuthenticatedUser, @Query('churchId') churchId?: string) {
    return this.rbac.listRoles(resolveTenantChurchId(user, churchId));
  }

  @Post('roles')
  @RequirePermissions('roles:write')
  createRole(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateRoleDto, @Query('churchId') churchId?: string) {
    return this.rbac.createCustomRole(resolveTenantChurchId(user, churchId), dto, user.id);
  }

  @Patch('roles/:id/permissions')
  @RequirePermissions('roles:write')
  updatePerms(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateRolePermissionsDto) {
    return this.rbac.updateRolePermissions(id, resolveTenantChurchId(user), dto, user.id);
  }
}

@Module({
  controllers: [RbacController],
  providers: [RbacService],
  exports: [RbacService],
})
export class RbacModule {}
