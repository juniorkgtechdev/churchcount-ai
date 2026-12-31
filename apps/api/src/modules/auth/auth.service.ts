import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { UserStatus } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.module';
import { EncryptionService } from '../../common/crypto/encryption.service';
import { AuditService } from '../audit/audit.module';
import { ChangePasswordDto, LoginDto, RefreshTokenDto, ResetPasswordDto } from './auth.dto';

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MIN = 15;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly encryption: EncryptionService,
    private readonly audit: AuditService,
  ) {}

  async login(dto: LoginDto, meta: { ipAddress?: string; userAgent?: string }) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase().trim() },
      include: {
        userRoles: {
          include: {
            role: {
              include: { rolePermissions: { include: { permission: true } } },
            },
          },
        },
        church: { select: { id: true, name: true, slug: true, timezone: true } },
      },
    });

    if (!user) {
      throw new UnauthorizedException('Credenciais inválidas');
    }

    if (user.status === UserStatus.BLOCKED || user.status === UserStatus.INACTIVE) {
      throw new ForbiddenException('Usuário bloqueado ou desativado');
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new ForbiddenException('Conta temporariamente bloqueada por excesso de tentativas');
    }

    const passwordValid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!passwordValid) {
      const failedCount = user.failedLoginCount + 1;
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: failedCount,
          lockedUntil: failedCount >= MAX_FAILED_ATTEMPTS ? new Date(Date.now() + LOCK_DURATION_MIN * 60_000) : null,
        },
      });
      await this.audit.log({
        churchId: user.churchId,
        userId: user.id,
        action: 'AUTH_LOGIN_FAILED',
        entityType: 'user',
        entityId: user.id,
        metadata: { failedCount },
        ipAddress: meta.ipAddress,
      });
      throw new UnauthorizedException('Credenciais inválidas');
    }

    const rawRefreshToken = crypto.randomBytes(48).toString('base64url');
    const refreshTokenHash = this.encryption.sha256(rawRefreshToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 3600_000);

    const session = await this.prisma.userSession.create({
      data: {
        userId: user.id,
        refreshTokenHash,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        expiresAt,
      },
    });

    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
    });

    const roles = user.userRoles.map((ur) => ur.role.code);
    const permissions = Array.from(
      new Set(user.userRoles.flatMap((ur) => ur.role.rolePermissions.map((rp) => rp.permission.code))),
    );

    const accessToken = await this.jwt.signAsync(
      { sub: user.id, email: user.email, sid: session.id, churchId: user.churchId },
      {
        secret: this.config.get<string>('JWT_ACCESS_SECRET') || 'dev_jwt_access_secret',
        expiresIn: this.config.get<string>('JWT_ACCESS_TTL') || '15m',
      },
    );

    await this.audit.log({
      churchId: user.churchId,
      userId: user.id,
      action: 'AUTH_LOGIN_SUCCESS',
      entityType: 'user_session',
      entityId: session.id,
      ipAddress: meta.ipAddress,
    });

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      expiresAt,
      sessionId: session.id,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        churchId: user.churchId,
        church: user.church,
        roles,
        permissions,
      },
    };
  }

  async refresh(dto: RefreshTokenDto) {
    const hash = this.encryption.sha256(dto.refreshToken);
    const session = await this.prisma.userSession.findUnique({
      where: { refreshTokenHash: hash },
      include: { user: true },
    });

    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token inválido ou revogado');
    }
    if (session.user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException('Usuário inativo ou bloqueado');
    }

    const newRawRefresh = crypto.randomBytes(48).toString('base64url');
    const newHash = this.encryption.sha256(newRawRefresh);
    const newExpiry = new Date(Date.now() + 7 * 24 * 3600_000);

    await this.prisma.userSession.update({
      where: { id: session.id },
      data: { refreshTokenHash: newHash, expiresAt: newExpiry },
    });

    const accessToken = await this.jwt.signAsync(
      { sub: session.user.id, email: session.user.email, sid: session.id, churchId: session.user.churchId },
      {
        secret: this.config.get<string>('JWT_ACCESS_SECRET') || 'dev_jwt_access_secret',
        expiresIn: this.config.get<string>('JWT_ACCESS_TTL') || '15m',
      },
    );

    return { accessToken, refreshToken: newRawRefresh, expiresAt: newExpiry };
  }

  async logout(sessionId: string, userId: string, churchId: string | null) {
    await this.prisma.userSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.audit.log({
      churchId,
      userId,
      action: 'AUTH_LOGOUT',
      entityType: 'user_session',
      entityId: sessionId,
    });
    return { success: true };
  }

  async listSessions(userId: string) {
    return this.prisma.userSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, ipAddress: true, userAgent: true, createdAt: true, expiresAt: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revokeSession(targetSessionId: string, actorUserId: string, churchId: string | null) {
    const updated = await this.prisma.userSession.updateMany({
      where: { id: targetSessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (updated.count === 0) {
      throw new BadRequestException('Sessão não encontrada ou já revogada');
    }
    await this.audit.log({
      churchId,
      userId: actorUserId,
      action: 'AUTH_SESSION_REVOKED',
      entityType: 'user_session',
      entityId: targetSessionId,
    });
    return { success: true };
  }

  async changePassword(userId: string, churchId: string | null, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();
    const ok = await bcrypt.compare(dto.currentPassword, user.passwordHash);
    if (!ok) throw new BadRequestException('Senha atual incorreta');

    const newHash = await bcrypt.hash(dto.newPassword, 12);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash: newHash } }),
      this.prisma.userSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await this.audit.log({
      churchId,
      userId,
      action: 'AUTH_PASSWORD_CHANGED',
      entityType: 'user',
      entityId: userId,
    });
    return { success: true, message: 'Senha alterada. Faça login novamente.' };
  }

  async requestPasswordReset(email: string) {
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
    // Always return neutral response to prevent email enumeration
    if (!user) {
      return { success: true, message: 'Se o e-mail existir, as instruções serão enviadas.' };
    }
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = this.encryption.sha256(rawToken);
    await this.prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt: new Date(Date.now() + 30 * 60_000),
      },
    });
    await this.audit.log({
      churchId: user.churchId,
      userId: user.id,
      action: 'AUTH_PASSWORD_RESET_REQUESTED',
      entityType: 'user',
      entityId: user.id,
    });
    // In production dispatch via SMTP/SES provider instead of returning token
    return {
      success: true,
      message: 'Se o e-mail existir, as instruções serão enviadas.',
      ...(process.env.NODE_ENV !== 'production' ? { devResetToken: rawToken } : {}),
    };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const tokenHash = this.encryption.sha256(dto.token);
    const rec = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });
    if (!rec || rec.usedAt || rec.expiresAt < new Date()) {
      throw new BadRequestException('Token de recuperação inválido ou expirado');
    }
    const newHash = await bcrypt.hash(dto.newPassword, 12);
    await this.prisma.$transaction([
      this.prisma.passwordResetToken.update({ where: { id: rec.id }, data: { usedAt: new Date() } }),
      this.prisma.user.update({ where: { id: rec.userId }, data: { passwordHash: newHash, failedLoginCount: 0, lockedUntil: null } }),
      this.prisma.userSession.updateMany({ where: { userId: rec.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await this.audit.log({
      churchId: rec.user.churchId,
      userId: rec.userId,
      action: 'AUTH_PASSWORD_RESET_COMPLETED',
      entityType: 'user',
      entityId: rec.userId,
    });
    return { success: true };
  }
}
