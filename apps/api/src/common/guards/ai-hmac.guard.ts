import { Injectable, CanActivate, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { EncryptionService } from '../crypto/encryption.service';

@Injectable()
export class AiHmacGuard implements CanActivate {
  constructor(private readonly encryption: EncryptionService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const timestamp = req.headers['x-ai-timestamp'] as string | undefined;
    const signature = req.headers['x-ai-signature'] as string | undefined;

    if (!timestamp || !signature) {
      throw new UnauthorizedException('Assinatura HMAC do motor de IA ausente');
    }

    const rawBody = typeof req.rawBody === 'string'
      ? req.rawBody
      : req.rawBody instanceof Buffer
        ? req.rawBody.toString('utf8')
        : JSON.stringify(req.body ?? {});

    if (!this.encryption.verifyAiSignature(rawBody, timestamp, signature)) {
      throw new UnauthorizedException('Assinatura HMAC inválida ou expirada');
    }
    return true;
  }
}
