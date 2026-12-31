# ChurchCount AI

Plataforma inteligente de contagem de pessoas e gestão multi-tenant de igrejas, com motor de IA desacoplado, painel Web administrativo, aplicativo Flutter e conformidade LGPD desde a concepção.

## Estrutura do Monorepo

- `apps/api` — Backend NestJS (REST + WebSocket Socket.IO + Prisma + PostgreSQL + Redis + Swagger).
- `apps/ai-engine` — Motor de visão computacional Python 3.12 (OpenCV + YOLO + ByteTrack + linhas virtuais + ReID anônima em Redis TTL + HMAC-SHA256).
- `apps/web` — Painel Administrativo Web (Next.js 14 + React + TypeScript + Tailwind CSS + Recharts + Socket.IO).
- `apps/mobile` — Aplicativo Flutter Android/iOS (login, escalas próprias e confirmação de presença).
- `infra/nginx` — Reverse proxy Nginx com suporte a WebSocket e bloqueio explícito de rotas de vídeo bruto (`/rtsp`, `/streams`).

## Regras Principais Implementadas

1. **Deduplicação em duas camadas**:
   - Edge/IA: ByteTrack + cruzamento direcional de linha virtual (`IN`/`OUT`) + ReID anônima em Redis com TTL por sessão (compartilhada entre todas as entradas).
   - Banco de dados: `UNIQUE(service_session_id, passage_identity_key)` no PostgreSQL + `prisma.$transaction` + lock distribuído em Redis.
2. **Classificação dinâmica por sessão**:
   - Exemplo validado em teste E2E: **João Silva** (staff cadastrado) é contabilizado como `STAFF` no culto da manhã (escalado + confirmado) e como `ADULT` no culto da noite (não escalado).
   - Identificação com confiança abaixo do limiar (`bioMatchThreshold`) cai automaticamente para visitante anônimo.
3. **LGPD e segurança**:
   - Visitantes: **zero** fotos e **zero** templates biométricos armazenados; chaves temporárias `reid:<session_id>:*` são purgadas automaticamente ao encerrar a sessão.
   - Staff e músicos: templates criptografados com **AES-256-GCM** na tabela segregada `biometric_templates`, vinculados a `privacy_consents`.
   - Credenciais RTSP de câmeras criptografadas com **AES-256-GCM** e jamais retornadas pela API.
   - Comunicação IA → NestJS assinada com **HMAC-SHA256** e proteção contra replay.
4. **Multi-tenant (`church_id`)**: isolamento estrito entre igrejas em usuários, câmeras, cultos, equipes, relatórios e biometria.

## Como Executar Localmente

### 1. Variáveis de ambiente e infraestrutura (PostgreSQL + Redis)

```bash
cp .env.example .env
docker compose up -d postgres redis
```

### 2. Banco de dados (Prisma Migrations + Seed)

```bash
ln -sf ../../.env apps/api/.env
pnpm install
pnpm --filter @churchcount/api prisma:generate
pnpm --filter @churchcount/api prisma:migrate
pnpm --filter @churchcount/api prisma:seed
```

Credenciais demo criadas pelo seed (senha: `ChurchCount@2026!`):
- `superadmin@churchcount.ai` (Super Admin)
- `admin@igrejacentral.org.br` (Administrador — Igreja Central Sede, ~3.000 membros)
- `pastor@igrejacentral.org.br` (Pastor / Liderança)
- `operador@igrejacentral.org.br` (Operador)
- `tecnico@igrejacentral.org.br` (Técnico)
- `coordenador@igrejacentral.org.br` (Coordenador de Músicos)
- `musico@igrejacentral.org.br` (Músico)
- `admin@campusnorte.org.br` (Administrador — tenant secundário para validação de isolamento)

### 3. Backend NestJS

```bash
pnpm --filter @churchcount/api start:dev
# API:     http://localhost:3001/api/v1
# Swagger: http://localhost:3001/api/docs
# Health:  http://localhost:3001/api/v1/health
```

### 4. Motor de IA Python

```bash
python3 -m venv apps/ai-engine/.venv
apps/ai-engine/.venv/bin/pip install -r apps/ai-engine/requirements.txt
# Em nó GPU/edge com câmeras RTSP reais, instale também:
# opencv-python-headless ultralytics supervision onnxruntime
PYTHONPATH=apps/ai-engine apps/ai-engine/.venv/bin/uvicorn src.main:app --host 0.0.0.0 --port 8000
```

### 5. Painel Web Next.js

```bash
pnpm --filter @churchcount/web dev
# http://localhost:3000
```

### 6. Aplicativo Flutter (Android / iOS)

```bash
cd apps/mobile
flutter pub get
flutter run --dart-define=API_URL=http://<IP_DA_API>:3001/api/v1
```

## Testes Automatizados

```bash
# Testes E2E NestJS contra PostgreSQL + Redis reais
pnpm --filter @churchcount/api test:e2e

# Testes unitários do motor de IA (linhas virtuais, ROI, ReID, matcher, HMAC)
PYTHONPATH=apps/ai-engine apps/ai-engine/.venv/bin/pytest apps/ai-engine/tests -v
```

## Execução em Produção (Docker Compose)

1. Gere segredos fortes no `.env`:
   - `JWT_ACCESS_SECRET` e `JWT_REFRESH_SECRET` (mín. 64 chars aleatórios)
   - `DATA_ENCRYPTION_KEY` (64 chars hex = 32 bytes para AES-256-GCM)
   - `AI_ENGINE_HMAC_SECRET` (segredo compartilhado entre IA e API)
   - `POSTGRES_PASSWORD`
2. Suba a stack completa com proxy Nginx e redes segregadas (`app_net` / `ai_net`):

```bash
docker compose --profile full up -d --build
```

3. Configure terminação TLS (Let's Encrypt / Traefik / Load Balancer) na frente do Nginx.
4. Execute `prisma migrate deploy` antes de expor o tráfego.
