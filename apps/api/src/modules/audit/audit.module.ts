import { Controller, Get, Global, Injectable, Module, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.module';
import { AuthenticatedUser, CurrentUser, RequirePermissions, resolveTenantChurchId } from '../../common/decorators/auth.decorators';

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(input: {
    churchId?: string | null;
    userId?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    metadata?: Record<string, unknown>;
    ipAddress?: string | null;
  }) {
    return this.prisma.auditLog.create({
      data: {
        churchId: input.churchId ?? null,
        userId: input.userId ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        metadata: input.metadata ? (input.metadata as Prisma.InputJsonValue) : Prisma.JsonNull,
        ipAddress: input.ipAddress ?? null,
      },
    });
  }

  async findAll(churchId: string, limit = 100) {
    return this.prisma.auditLog.findMany({
      where: { churchId },
      include: { user: { select: { id: true, fullName: true, email: true } } },
      orderBy: { createdAt: 'desc' },
      take: Math.min(limit, 500),
    });
  }
}

@ApiTags('Audit')
@ApiBearerAuth()
@Controller('audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions('audit:read')
  findAll(@CurrentUser() user: AuthenticatedUser, @Query('churchId') churchId?: string, @Query('limit') limit?: string) {
    const tenantId = resolveTenantChurchId(user, churchId);
    return this.audit.findAll(tenantId, limit ? Number(limit) : 100);
  }
}

@Global()
@Module({
  controllers: [AuditController],
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
