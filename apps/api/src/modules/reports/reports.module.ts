import { Controller, Get, Header, Injectable, Module, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ServiceSessionStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.module';
import { AuthenticatedUser, CurrentUser, RequirePermissions, resolveTenantChurchId } from '../../common/decorators/auth.decorators';

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Real-time Dashboard summary scoped by church_id.
   */
  async getDashboard(churchId: string) {
    const [church, activeSessions, recentSessions, cameras, staffTotal, musicianTotal, openMaintenance] = await Promise.all([
      this.prisma.church.findUnique({ where: { id: churchId }, select: { id: true, name: true, estimatedMembers: true, timezone: true, biometricEnabled: true } }),
      this.prisma.serviceSession.findMany({
        where: { churchId, status: ServiceSessionStatus.IN_PROGRESS },
        include: { service: { select: { name: true } } },
        orderBy: { scheduledStartAt: 'asc' },
      }),
      this.prisma.serviceSession.findMany({
        where: { churchId, status: { in: [ServiceSessionStatus.IN_PROGRESS, ServiceSessionStatus.CLOSED, ServiceSessionStatus.SCHEDULED] } },
        include: { service: { select: { name: true } } },
        orderBy: { scheduledStartAt: 'desc' },
        take: 12,
      }),
      this.prisma.camera.findMany({
        where: { churchId },
        select: { id: true, name: true, status: true, fps: true, resolution: true, lastConnectionAt: true, entrance: { select: { name: true } } },
      }),
      this.prisma.staffMember.count({ where: { churchId, status: 'ACTIVE' } }),
      this.prisma.musician.count({ where: { churchId, status: 'ACTIVE' } }),
      this.prisma.maintenanceRecord.count({ where: { churchId, status: { in: ['OPEN', 'IN_PROGRESS'] } } }),
    ]);

    const participations = recentSessions.reduce(
      (acc, s) => ({
        total: acc.total + s.totalCount,
        adults: acc.adults + s.adultCount,
        children: acc.children + s.childCount,
        staff: acc.staff + s.staffCount,
        musicians: acc.musicians + s.musicianCount,
      }),
      { total: 0, adults: 0, children: 0, staff: 0, musicians: 0 },
    );

    return {
      church,
      activeSessions,
      recentSessions,
      cameras,
      cameraSummary: {
        total: cameras.length,
        online: cameras.filter((c) => c.status === 'ONLINE').length,
        offline: cameras.filter((c) => c.status === 'OFFLINE').length,
      },
      teamSummary: { activeStaff: staffTotal, activeMusicians: musicianTotal, openMaintenance },
      participationsSummary: {
        ...participations,
        note: 'Representa total de participações (soma de cultos), NÃO pessoas únicas distintas entre cultos diferentes.',
      },
    };
  }

  /**
   * Attendance report by period, explicitly separating participations from identified unique team members.
   */
  async getAttendanceReport(churchId: string, from?: string, to?: string, serviceId?: string) {
    const where: Record<string, unknown> = { churchId };
    if (serviceId) where.serviceId = serviceId;
    if (from || to) {
      where.serviceDate = {
        ...(from ? { gte: new Date(from) } : {}),
        ...(to ? { lte: new Date(to) } : {}),
      };
    }

    const sessions = await this.prisma.serviceSession.findMany({
      where,
      include: { service: { select: { name: true } } },
      orderBy: { scheduledStartAt: 'asc' },
    });

    const sessionIds = sessions.map((s) => s.id);
    const [distinctStaff, distinctMusicians] = sessionIds.length
      ? await Promise.all([
          this.prisma.countEvent.findMany({
            where: { churchId, serviceSessionId: { in: sessionIds }, staffMemberId: { not: null } },
            distinct: ['staffMemberId'],
            select: { staffMemberId: true },
          }),
          this.prisma.countEvent.findMany({
            where: { churchId, serviceSessionId: { in: sessionIds }, musicianId: { not: null } },
            distinct: ['musicianId'],
            select: { musicianId: true },
          }),
        ])
      : [[], []];

    const totals = sessions.reduce(
      (acc, s) => ({
        sessions: acc.sessions + 1,
        totalParticipations: acc.totalParticipations + s.totalCount,
        adults: acc.adults + s.adultCount,
        children: acc.children + s.childCount,
        staffParticipations: acc.staffParticipations + s.staffCount,
        musicianParticipations: acc.musicianParticipations + s.musicianCount,
      }),
      { sessions: 0, totalParticipations: 0, adults: 0, children: 0, staffParticipations: 0, musicianParticipations: 0 },
    );

    return {
      metricSemantics: {
        participations: 'Soma das presenças em cada sessão (uma mesma pessoa em dois cultos conta 2 participações).',
        distinctVisitors: 'Não calculado entre cultos diferentes por conformidade LGPD (visitantes são anônimos sem biometria).',
        distinctIdentifiedTeam: 'Valor exato somente para staff e músicos com identificação/escala confirmada.',
      },
      totals: {
        ...totals,
        distinctIdentifiedStaff: distinctStaff.length,
        distinctIdentifiedMusicians: distinctMusicians.length,
      },
      sessions,
    };
  }

  async exportAttendanceCsv(churchId: string, from?: string, to?: string): Promise<string> {
    const report = await this.getAttendanceReport(churchId, from, to);
    const header = 'Sessao,Culto,Data,Status,Total_Participacoes,Adultos,Criancas,Staff,Musicos';
    const rows = report.sessions.map((s) => {
      const dateStr = s.serviceDate.toISOString().slice(0, 10);
      const safeTitle = `"${s.title.replace(/"/g, '""')}"`;
      const safeSvc = `"${s.service.name.replace(/"/g, '""')}"`;
      return [safeTitle, safeSvc, dateStr, s.status, s.totalCount, s.adultCount, s.childCount, s.staffCount, s.musicianCount].join(',');
    });
    return [header, ...rows].join('\n');
  }
}

@ApiTags('Reports')
@ApiBearerAuth()
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('dashboard')
  @RequirePermissions('reports:read')
  dashboard(@CurrentUser() user: AuthenticatedUser, @Query('churchId') churchId?: string) {
    return this.reports.getDashboard(resolveTenantChurchId(user, churchId));
  }

  @Get('attendance')
  @RequirePermissions('reports:read')
  attendance(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('serviceId') serviceId?: string,
    @Query('churchId') churchId?: string,
  ) {
    return this.reports.getAttendanceReport(resolveTenantChurchId(user, churchId), from, to, serviceId);
  }

  @Get('attendance/export/csv')
  @RequirePermissions('reports:export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="churchcount-frequencia.csv"')
  exportCsv(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('churchId') churchId?: string,
  ) {
    return this.reports.exportAttendanceCsv(resolveTenantChurchId(user, churchId), from, to);
  }
}

@Module({
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
