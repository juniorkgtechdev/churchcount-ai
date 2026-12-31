import { Global, Module } from '@nestjs/common';
import { EncryptionService } from './crypto/encryption.service';
import { AiHmacGuard } from './guards/ai-hmac.guard';

@Global()
@Module({
  providers: [EncryptionService, AiHmacGuard],
  exports: [EncryptionService, AiHmacGuard],
})
export class CommonModule {}
