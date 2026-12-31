import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  ClassificationSource,
  CountCategory,
  DetectionDirection,
  PersonType,
  Prisma,
  ScheduleAssignmentStatus,
  ServiceSessionStatus,
  TeamAttendanceStatus,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.module';
import { RedisService } from '../../redis/redis.module';
import { CountingGateway } from './counting.gateway';
import { AuditService } from '../audit/audit.module';

export interface IngestDetectionInput {
  churchId: string;
  serviceSessionId: string;
  entranceId: string;
  cameraId: string;
  externalEventId: string;
  trackerId: string;
  reidClusterId: string;
  direction: DetectionDirection;
  visualCategoryHint: 'ADULT' | 'CHILD';
  visualConfidence: number;
  matchedPersonType?: PersonType | null;
  matchedPersonId?: string | null;
  matchConfidence?: number | null;
  detectedAt?: string;
}

export interface IngestDetectionResult {
  counted: boolean;
  deduplicated: boolean;
  reason: string;
  category?: CountCategory;
  classificationSource?: ClassificationSource;
  passageIdentityKey?: string;
  countEventId?: string;
  sessionTotals?: {
    totalCount: number;
    adultCount: number;
    childCount: number;
    staffCount: number;
    musicianCount: number;
  };
}

@Injectable()
export class CountingService {
  private readonly logger = new Logger(CountingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly gateway: CountingGateway,
    private readonly audit: AuditService,
  ) {}

  /**
   * Core counting, dynamic session classification, and cross-entrance deduplication engine.
   * Safe against concurrent duplicate events from multiple cameras/entrances.
   */
  async ingestDetection(input: IngestDetectionInput): Promise<IngestDetectionResult> {
    const session = await this.prisma.serviceSession.findFirst({
      where: { id: input.serviceSessionId, churchId: input.churchId },
      include: { church: { select: { bioMatchThreshold: true, biometricEnabled: true } } },
    });
    if (!session) throw new NotFoundException('Sessão de culto não encontrada para este tenant');
    if (session.status !== ServiceSessionStatus.IN_PROGRESS) {
      throw new BadRequestException(`Sessão não está em andamento (status atual: ${session.status})`);
    }

    // Validate entrance & camera belong to this church
    const [entrance, camera] = await Promise.all([
      this.prisma.entrance.findFirst({ where: { id: input.entranceId, churchId: input.churchId } }),
      this.prisma.camera.findFirst({ where: { id: input.cameraId, churchId: input.churchId } }),
    ]);
    if (!entrance || !camera) {
      throw new BadRequestException('Entrada ou câmera inválida para esta igreja');
    }

    // Idempotency check on externalEventId (prevents replay/retry duplication from AI engine)
    const existingDetection = await this.prisma.detection.findUnique({
      where: { churchId_externalEventId: { churchId: input.churchId, externalEventId: input.externalEventId } },
    });
    if (existingDetection) {
      return { counted: false, deduplicated: true, reason: 'EXTERNAL_EVENT_ALREADY_PROCESSED' };
    }

    // Rule 5: Exit (OUT) does NOT create a new count. Record passage for telemetry only.
    if (input.direction === DetectionDirection.OUT) {
      await this.prisma.detection.create({
        data: {
          churchId: input.churchId,
          serviceSessionId: input.serviceSessionId,
          entranceId: input.entranceId,
          cameraId: input.cameraId,
          externalEventId: input.externalEventId,
          trackerId: input.trackerId,
          reidClusterId: input.reidClusterId,
          direction: DetectionDirection.OUT,
          visualCategoryHint: input.visualCategoryHint === 'CHILD' ? CountCategory.CHILD : CountCategory.ADULT,
          visualConfidence: input.visualConfidence,
          deduplicated: false,
          detectedAt: input.detectedAt ? new Date(input.detectedAt) : new Date(),
        },
      });
      return { counted: false, deduplicated: false, reason: 'EXIT_EVENT_IGNORED_FOR_COUNT' };
    }

    // Determine dynamic category strictly using CURRENT session schedule + participation
    const bioThreshold = session.church.bioMatchThreshold ?? 0.82;
    const isReliableMatch =
      session.church.biometricEnabled &&
      input.matchedPersonType &&
      input.matchedPersonId &&
      (input.matchConfidence ?? 0) >= bioThreshold;

    let category: CountCategory = input.visualCategoryHint === 'CHILD' ? CountCategory.CHILD : CountCategory.ADULT;
    let classificationSource: ClassificationSource = ClassificationSource.ANONYMOUS_AI;
    let passageIdentityKey = `anon:${input.reidClusterId}`;
    let staffMemberId: string | null = null;
    let musicianId: string | null = null;
    let confidence = input.visualConfidence;

    if (isReliableMatch && input.matchedPersonType && input.matchedPersonId) {
      const personId = input.matchedPersonId;
      confidence = input.matchConfidence ?? confidence;

      if (input.matchedPersonType === PersonType.STAFF) {
        const schedule = await this.prisma.staffSchedule.findUnique({
          where: { serviceSessionId_staffMemberId: { serviceSessionId: input.serviceSessionId, staffMemberId: personId } },
        });
        const attendance = await this.prisma.teamAttendance.findUnique({
          where: { serviceSessionId_personType_personId: { serviceSessionId: input.serviceSessionId, personType: PersonType.STAFF, personId } },
        });

        const isScheduledAndActive =
          schedule &&
          schedule.status !== ScheduleAssignmentStatus.DECLINED &&
          schedule.status !== ScheduleAssignmentStatus.CANCELLED &&
          schedule.status !== ScheduleAssignmentStatus.SUBSTITUTED;
        const isConfirmed =
          schedule?.status === ScheduleAssignmentStatus.CONFIRMED ||
          attendance?.status === TeamAttendanceStatus.CONFIRMED ||
          attendance?.status === TeamAttendanceStatus.VALIDATED_BY_AI;

        // Deduplicate person identity across BOTH entrances in this session
        passageIdentityKey = `staff:${personId}`;

        if (isScheduledAndActive && isConfirmed) {
          category = CountCategory.STAFF;
          classificationSource = ClassificationSource.BIOMETRIC_AND_SCHEDULE;
          staffMemberId = personId;
        } else {
          // Rule 6 & 7: Registered staff NOT scheduled/confirmed in this session -> VISITOR (ADULT)
          category = CountCategory.ADULT;
          classificationSource = ClassificationSource.REGISTERED_UNSCHEDULED_AS_VISITOR;
        }
      } else if (input.matchedPersonType === PersonType.MUSICIAN) {
        const schedule = await this.prisma.musicianSchedule.findUnique({
          where: { serviceSessionId_musicianId: { serviceSessionId: input.serviceSessionId, musicianId: personId } },
        });
        const attendance = await this.prisma.teamAttendance.findUnique({
          where: { serviceSessionId_personType_personId: { serviceSessionId: input.serviceSessionId, personType: PersonType.MUSICIAN, personId } },
        });

        const isScheduledAndActive =
          schedule &&
          schedule.status !== ScheduleAssignmentStatus.DECLINED &&
          schedule.status !== ScheduleAssignmentStatus.CANCELLED &&
          schedule.status !== ScheduleAssignmentStatus.SUBSTITUTED;
        const isConfirmed =
          schedule?.status === ScheduleAssignmentStatus.CONFIRMED ||
          attendance?.status === TeamAttendanceStatus.CONFIRMED ||
          attendance?.status === TeamAttendanceStatus.VALIDATED_BY_AI;

        passageIdentityKey = `musician:${personId}`;

        if (isScheduledAndActive && isConfirmed) {
          category = CountCategory.MUSICIAN;
          classificationSource = ClassificationSource.BIOMETRIC_AND_SCHEDULE;
          musicianId = personId;
        } else {
          // Registered musician NOT scheduled/confirmed in this session -> VISITOR (ADULT)
          category = CountCategory.ADULT;
          classificationSource = ClassificationSource.REGISTERED_UNSCHEDULED_AS_VISITOR;
        }
      }
    }

    // Distributed short lock on (session + identityKey) to reduce lock contention before DB UNIQUE check
    const lockKey = `count:${input.serviceSessionId}:${passageIdentityKey}`;
    await this.redis.acquireLock(lockKey, 2500);

    try {
      const txResult = await this.prisma.$transaction(async (tx) => {
        // Save detection (NO photo, NO raw embedding stored — LGPD compliant)
        await tx.detection.create({
          data: {
            churchId: input.churchId,
            serviceSessionId: input.serviceSessionId,
            entranceId: input.entranceId,
            cameraId: input.cameraId,
            externalEventId: input.externalEventId,
            trackerId: input.trackerId,
            reidClusterId: input.reidClusterId,
            direction: input.direction,
            visualCategoryHint: input.visualCategoryHint === 'CHILD' ? CountCategory.CHILD : CountCategory.ADULT,
            visualConfidence: input.visualConfidence,
            matchedPersonType: isReliableMatch ? input.matchedPersonType ?? null : null,
            matchedPersonId: isReliableMatch ? input.matchedPersonId ?? null : null,
            matchConfidence: isReliableMatch ? input.matchConfidence ?? null : null,
            deduplicated: false,
            detectedAt: input.detectedAt ? new Date(input.detectedAt) : new Date(),
          },
        });

        // Atomic uniqueness guard at PostgreSQL level:
        // @@unique([serviceSessionId, passageIdentityKey])
        const existingCount = await tx.countEvent.findUnique({
          where: {
            serviceSessionId_passageIdentityKey: {
              serviceSessionId: input.serviceSessionId,
              passageIdentityKey,
            },
          },
        });

        if (existingCount) {
          await tx.detection.updateMany({
            where: { churchId: input.churchId, externalEventId: input.externalEventId },
            data: { deduplicated: true },
          });
          return { counted: false, deduplicated: true, reason: 'ALREADY_COUNTED_IN_SESSION' };
        }

        const countEvent = await tx.countEvent.create({
          data: {
            churchId: input.churchId,
            serviceSessionId: input.serviceSessionId,
            entranceId: input.entranceId,
            cameraId: input.cameraId,
            passageIdentityKey,
            idempotencyKey: `evt:${input.churchId}:${input.externalEventId}`,
            category,
            classificationSource,
            confidence,
            staffMemberId,
            musicianId,
            countedAt: input.detectedAt ? new Date(input.detectedAt) : new Date(),
          },
        });

        // Atomically update session counters
        const incrementData: Prisma.ServiceSessionUpdateInput = {
          totalCount: { increment: 1 },
          ...(category === CountCategory.ADULT ? { adultCount: { increment: 1 } } : {}),
          ...(category === CountCategory.CHILD ? { childCount: { increment: 1 } } : {}),
          ...(category === CountCategory.STAFF ? { staffCount: { increment: 1 } } : {}),
          ...(category === CountCategory.MUSICIAN ? { musicianCount: { increment: 1 } } : {}),
        };

        const updatedSession = await tx.serviceSession.update({
          where: { id: input.serviceSessionId },
          data: incrementData,
          select: {
            totalCount: true,
            adultCount: true,
            childCount: true,
            staffCount: true,
            musicianCount: true,
          },
        });

        return {
          counted: true,
          deduplicated: false,
          reason: 'COUNTED',
          countEventId: countEvent.id,
          sessionTotals: updatedSession,
        };
      });

      if (txResult.counted && txResult.sessionTotals) {
        this.gateway.emitCountUpdate(input.churchId, {
          serviceSessionId: input.serviceSessionId,
          entranceId: input.entranceId,
          category,
          classificationSource,
          totals: txResult.sessionTotals,
          countedAt: new Date().toISOString(),
        });
      }

      return {
        ...txResult,
        ...(txResult.counted ? { category, classificationSource, passageIdentityKey } : {}),
      };
    } catch (err) {
      // Handle race condition where two parallel transactions hit the UNIQUE constraint simultaneously
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        this.logger.warn(`Concurrent duplicate blocked by DB constraint for ${passageIdentityKey}`);
        return { counted: false, deduplicated: true, reason: 'CONCURRENT_DUPLICATE_BLOCKED' };
      }
      throw err;
    } finally {
      await this.redis.releaseLock(lockKey);
    }
  }

  /**
   * Manual audited correction/check-in by authorized operator/admin.
   */
  async manualCheckIn(input: {
    churchId: string;
    serviceSessionId: string;
    entranceId: string;
    category: CountCategory;
    personType?: PersonType;
    personId?: string;
    actorId: string;
    note?: string;
  }) {
    const key = input.personType && input.personId
      ? `${input.personType.toLowerCase()}:${input.personId}`
      : `manual:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;

    const res = await this.prisma.$transaction(async (tx) => {
      const ev = await tx.countEvent.create({
        data: {
          churchId: input.churchId,
          serviceSessionId: input.serviceSessionId,
          entranceId: input.entranceId,
          passageIdentityKey: key,
          idempotencyKey: `manual:${input.serviceSessionId}:${key}`,
          category: input.category,
          classificationSource: ClassificationSource.MANUAL_CHECKIN_AND_SCHEDULE,
          confidence: 1.0,
          staffMemberId: input.personType === PersonType.STAFF ? input.personId : null,
          musicianId: input.personType === PersonType.MUSICIAN ? input.personId : null,
        },
      });
      const totals = await tx.serviceSession.update({
        where: { id: input.serviceSessionId },
        data: {
          totalCount: { increment: 1 },
          ...(input.category === CountCategory.ADULT ? { adultCount: { increment: 1 } } : {}),
          ...(input.category === CountCategory.CHILD ? { childCount: { increment: 1 } } : {}),
          ...(input.category === CountCategory.STAFF ? { staffCount: { increment: 1 } } : {}),
          ...(input.category === CountCategory.MUSICIAN ? { musicianCount: { increment: 1 } } : {}),
        },
        select: { totalCount: true, adultCount: true, childCount: true, staffCount: true, musicianCount: true },
      });
      return { ev, totals };
    });

    await this.audit.log({
      churchId: input.churchId,
      userId: input.actorId,
      action: 'COUNT_MANUAL_CHECKIN',
      entityType: 'count_event',
      entityId: res.ev.id,
      metadata: { category: input.category, note: input.note },
    });

    this.gateway.emitCountUpdate(input.churchId, {
      serviceSessionId: input.serviceSessionId,
      entranceId: input.entranceId,
      category: input.category,
      classificationSource: ClassificationSource.MANUAL_CHECKIN_AND_SCHEDULE,
      totals: res.totals,
      countedAt: new Date().toISOString(),
    });

    return res;
  }

  async getSessionLiveSummary(serviceSessionId: string, churchId: string) {
    const session = await this.prisma.serviceSession.findFirst({
      where: { id: serviceSessionId, churchId },
      select: {
        id: true,
        title: true,
        status: true,
        serviceDate: true,
        totalCount: true,
        adultCount: true,
        childCount: true,
        staffCount: true,
        musicianCount: true,
        actualOpenedAt: true,
        actualClosedAt: true,
      },
    });
    if (!session) throw new NotFoundException('Sessão não encontrada');

    const [byEntrance, deduplicatedCount, recentEvents] = await Promise.all([
      this.prisma.countEvent.groupBy({
        by: ['entranceId', 'category'],
        where: { serviceSessionId, churchId },
        _count: { _all: true },
      }),
      this.prisma.detection.count({ where: { serviceSessionId, churchId, deduplicated: true } }),
      this.prisma.countEvent.findMany({
        where: { serviceSessionId, churchId },
        include: { entrance: { select: { name: true, code: true } } },
        orderBy: { countedAt: 'desc' },
        take: 25,
      }),
    ]);

    return {
      session,
      byEntrance,
      deduplicatedDetectionsBlocked: deduplicatedCount,
      recentEvents,
    };
  }
}
