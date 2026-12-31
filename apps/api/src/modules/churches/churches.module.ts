import { Body, Controller, Get, Injectable, Module, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import { PrismaService } from '../../prisma/prisma.module';
import { AuthenticatedUser, CurrentUser, RequirePermissions, RequireRoles } from '../../common/decorators/auth.decorators';
import { AuditService } from '../audit/audit.module';

class CreateChurchDto {
  @IsString() name!: string;
  @IsString() slug!: string;
  @IsOptional() @IsString() document?: string;
  @IsOptional() @IsString() timezone?: string;
  @IsOptional() @IsInt() @Min(1) estimatedMembers?: number;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsString() state?: string;
  @IsOptional() @IsBoolean() biometricEnabled?: boolean;
}

class UpdateChurchDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsInt() @Min(1) estimatedMembers?: number;
  @IsOptional() @IsNumber() @Min(0.4) @Max(0.99) reidMatchThreshold?: number;
  @IsOptional() @IsNumber() @Min(0.5) @Max(0.99) bioMatchThreshold?: number;
  @IsOptional() @IsInt() @Min(1) @Max(720) tempDataRetentionH?: number;
  @IsOptional() @IsBoolean() biometricEnabled?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

@Injectable()
export class ChurchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(user: AuthenticatedUser) {
    if (user.roles.includes('SUPER_ADMIN')) {
      return this.prisma.church.findMany({ orderBy: { createdAt: 'asc' } });
    }
    return this.prisma.church.findMany({ where: { id: user.churchId ?? undefined } });
  }

  async findOne(id: string, user: AuthenticatedUser) {
    if (!user.roles.includes('SUPER_ADMIN') && user.churchId !== id) {
      throw new NotFoundException('Igreja não encontrada');
    }
    const church = await this.prisma.church.findUnique({ where: { id } });
    if (!church) throw new NotFoundException('Igreja não encontrada');
    return church;
  }

  async create(dto: CreateChurchDto, actorId: string) {
    const church = await this.prisma.church.create({ data: dto });
    await this.audit.log({ churchId: church.id, userId: actorId, action: 'CHURCH_CREATED', entityType: 'church', entityId: church.id });
    return church;
  }

  async update(id: string, dto: UpdateChurchDto, user: AuthenticatedUser) {
    await this.findOne(id, user);
    const updated = await this.prisma.church.update({ where: { id }, data: dto });
    await this.audit.log({ churchId: id, userId: user.id, action: 'CHURCH_UPDATED', entityType: 'church', entityId: id });
    return updated;
  }
}

@ApiTags('Churches')
@ApiBearerAuth()
@Controller('churches')
export class ChurchesController {
  constructor(private readonly churches: ChurchesService) {}

  @Get()
  @RequirePermissions('churches:read')
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.churches.list(user);
  }

  @Get(':id')
  @RequirePermissions('churches:read')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.churches.findOne(id, user);
  }

  @Post()
  @RequireRoles('SUPER_ADMIN')
  create(@Body() dto: CreateChurchDto, @CurrentUser() user: AuthenticatedUser) {
    return this.churches.create(dto, user.id);
  }

  @Patch(':id')
  @RequirePermissions('churches:write')
  update(@Param('id') id: string, @Body() dto: UpdateChurchDto, @CurrentUser() user: AuthenticatedUser) {
    return this.churches.update(id, dto, user);
  }
}

@Module({
  controllers: [ChurchesController],
  providers: [ChurchesService],
  exports: [ChurchesService],
})
export class ChurchesModule {}
