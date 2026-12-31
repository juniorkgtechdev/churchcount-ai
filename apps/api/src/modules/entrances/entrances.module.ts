import { Body, Controller, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString } from 'class-validator';
import { PrismaService } from '../../prisma/prisma.module';
import { AuthenticatedUser, CurrentUser, RequirePermissions, resolveTenantChurchId } from '../../common/decorators/auth.decorators';

class CreateEntranceDto {
  @IsString() name!: string;
  @IsString() code!: string;
  @IsOptional() @IsString() description?: string;
}

class UpdateEntranceDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

@Injectable()
export class EntrancesService {
  constructor(private readonly prisma: PrismaService) {}

  list(churchId: string) {
    return this.prisma.entrance.findMany({
      where: { churchId },
      include: { cameras: { select: { id: true, name: true, status: true, resolution: true, fps: true, lastConnectionAt: true } } },
      orderBy: { name: 'asc' },
    });
  }

  create(churchId: string, dto: CreateEntranceDto) {
    return this.prisma.entrance.create({
      data: { churchId, name: dto.name, code: dto.code.toUpperCase(), description: dto.description },
    });
  }

  async update(id: string, churchId: string, dto: UpdateEntranceDto) {
    const exists = await this.prisma.entrance.findFirst({ where: { id, churchId } });
    if (!exists) throw new NotFoundException('Entrada não encontrada');
    return this.prisma.entrance.update({ where: { id }, data: dto });
  }
}

@ApiTags('Entrances')
@ApiBearerAuth()
@Controller('entrances')
export class EntrancesController {
  constructor(private readonly entrances: EntrancesService) {}

  @Get()
  @RequirePermissions('entrances:read')
  list(@CurrentUser() user: AuthenticatedUser, @Query('churchId') churchId?: string) {
    return this.entrances.list(resolveTenantChurchId(user, churchId));
  }

  @Post()
  @RequirePermissions('entrances:write')
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateEntranceDto, @Query('churchId') churchId?: string) {
    return this.entrances.create(resolveTenantChurchId(user, churchId), dto);
  }

  @Patch(':id')
  @RequirePermissions('entrances:write')
  update(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateEntranceDto) {
    return this.entrances.update(id, resolveTenantChurchId(user), dto);
  }
}

@Module({
  controllers: [EntrancesController],
  providers: [EntrancesService],
  exports: [EntrancesService],
})
export class EntrancesModule {}
