import { PrismaClient, CameraProtocol, CameraStatus, MemberStatus, ServiceSessionStatus, ScheduleAssignmentStatus, TeamAttendanceStatus, LegalBasis, PersonType, UserStatus } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';

const prisma = new PrismaClient();

function encryptSecret(plaintext: string): string {
  const keyHex = process.env.DATA_ENCRYPTION_KEY || '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const key = Buffer.from(keyHex, 'hex');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

const PERMISSIONS: Array<{ code: string; module: string; description: string }> = [
  { code: 'churches:read', module: 'churches', description: 'Visualizar igrejas' },
  { code: 'churches:write', module: 'churches', description: 'Gerenciar igrejas e configurações globais' },
  { code: 'users:read', module: 'users', description: 'Visualizar usuários' },
  { code: 'users:write', module: 'users', description: 'Gerenciar usuários e bloqueios' },
  { code: 'roles:read', module: 'rbac', description: 'Visualizar perfis e permissões' },
  { code: 'roles:write', module: 'rbac', description: 'Criar e editar perfis/permissões' },
  { code: 'audit:read', module: 'audit', description: 'Consultar logs de auditoria' },
  { code: 'entrances:read', module: 'entrances', description: 'Visualizar entradas' },
  { code: 'entrances:write', module: 'entrances', description: 'Gerenciar entradas' },
  { code: 'cameras:read', module: 'cameras', description: 'Visualizar câmeras e status' },
  { code: 'cameras:write', module: 'cameras', description: 'Cadastrar e configurar câmeras' },
  { code: 'cameras:stream_meta', module: 'cameras', description: 'Monitorar disponibilidade e metadados das câmeras' },
  { code: 'services:read', module: 'services', description: 'Consultar cultos e agendas' },
  { code: 'services:write', module: 'services', description: 'Criar, editar e cancelar cultos' },
  { code: 'services:session_control', module: 'services', description: 'Abrir/encerrar sessões manualmente' },
  { code: 'counting:read', module: 'counting', description: 'Consultar contagens e sessões em andamento' },
  { code: 'counting:override', module: 'counting', description: 'Realizar correções manuais auditadas de contagem' },
  { code: 'staff:read', module: 'staff', description: 'Visualizar staff' },
  { code: 'staff:write', module: 'staff', description: 'Gerenciar staff e escalas' },
  { code: 'musicians:read', module: 'musicians', description: 'Visualizar músicos e escalas' },
  { code: 'musicians:write', module: 'musicians', description: 'Gerenciar músicos e criar escalas' },
  { code: 'musicians:self_respond', module: 'musicians', description: 'Visualizar próprias escalas e confirmar/recusar' },
  { code: 'maintenance:read', module: 'maintenance', description: 'Consultar registros de manutenção' },
  { code: 'maintenance:write', module: 'maintenance', description: 'Gerenciar manutenções e equipamentos' },
  { code: 'reports:read', module: 'reports', description: 'Visualizar dashboards e relatórios' },
  { code: 'reports:export', module: 'reports', description: 'Exportar relatórios em PDF/Excel/CSV' },
  { code: 'biometrics:manage', module: 'privacy', description: 'Gerenciar consentimentos e templates biométricos LGPD' },
];

const ROLE_DEFINITIONS: Record<string, { name: string; description: string; permissions: string[] }> = {
  SUPER_ADMIN: {
    name: 'Super Admin',
    description: 'Acesso total, configurações globais, igrejas e usuários',
    permissions: PERMISSIONS.map((p) => p.code),
  },
  ADMIN: {
    name: 'Administrador',
    description: 'Gestão de cultos, câmeras, relatórios, usuários e equipes',
    permissions: [
      'churches:read', 'users:read', 'users:write', 'roles:read', 'audit:read',
      'entrances:read', 'entrances:write', 'cameras:read', 'cameras:write', 'cameras:stream_meta',
      'services:read', 'services:write', 'services:session_control',
      'counting:read', 'counting:override', 'staff:read', 'staff:write',
      'musicians:read', 'musicians:write', 'maintenance:read', 'maintenance:write',
      'reports:read', 'reports:export', 'biometrics:manage',
    ],
  },
  PASTOR: {
    name: 'Pastor / Liderança',
    description: 'Visualização de relatórios, indicadores e histórico de frequência',
    permissions: ['services:read', 'counting:read', 'reports:read', 'reports:export', 'staff:read', 'musicians:read'],
  },
  OPERATOR: {
    name: 'Operador',
    description: 'Monitoramento das entradas, acompanhamento dos cultos e consulta de contagens',
    permissions: ['entrances:read', 'cameras:read', 'cameras:stream_meta', 'services:read', 'services:session_control', 'counting:read', 'staff:read'],
  },
  TECHNICIAN: {
    name: 'Técnico',
    description: 'Configuração de câmeras, monitoramento de infraestrutura e manutenção',
    permissions: ['entrances:read', 'cameras:read', 'cameras:write', 'cameras:stream_meta', 'maintenance:read', 'maintenance:write'],
  },
  MUSIC_COORDINATOR: {
    name: 'Coordenador de Músicos',
    description: 'Cadastro de músicos, criação de escalas e confirmação de participação',
    permissions: ['services:read', 'musicians:read', 'musicians:write', 'musicians:self_respond', 'reports:read'],
  },
  MUSICIAN: {
    name: 'Músico',
    description: 'Visualização de escalas próprias e confirmação ou recusa de participação',
    permissions: ['services:read', 'musicians:self_respond'],
  },
};

const INSTRUMENTS = [
  { code: 'KEYBOARD', name: 'Teclado', category: 'Keys' },
  { code: 'PIANO', name: 'Piano', category: 'Keys' },
  { code: 'ELECTRIC_GUITAR', name: 'Guitarra', category: 'Strings' },
  { code: 'ACOUSTIC_GUITAR', name: 'Violão', category: 'Strings' },
  { code: 'BASS', name: 'Baixo', category: 'Strings' },
  { code: 'DRUMS', name: 'Bateria', category: 'Percussion' },
  { code: 'PERCUSSION', name: 'Percussão', category: 'Percussion' },
  { code: 'VOCAL', name: 'Vocal', category: 'Vocals' },
  { code: 'BACKING_VOCAL', name: 'Backing vocal', category: 'Vocals' },
  { code: 'WORSHIP_LEADER', name: 'Líder de louvor', category: 'Leadership' },
];

async function main() {
  console.log('🌱 Iniciando seed do ChurchCount AI...');

  // 1. Permissions
  const permMap = new Map<string, string>();
  for (const p of PERMISSIONS) {
    const rec = await prisma.permission.upsert({
      where: { code: p.code },
      update: { module: p.module, description: p.description },
      create: p,
    });
    permMap.set(p.code, rec.id);
  }

  // 2. Global System Roles
  const roleMap = new Map<string, string>();
  for (const [code, def] of Object.entries(ROLE_DEFINITIONS)) {
    let role = await prisma.role.findFirst({ where: { churchId: null, code } });
    if (!role) {
      role = await prisma.role.create({
        data: { code, name: def.name, description: def.description, isSystem: true, churchId: null },
      });
    }
    roleMap.set(code, role.id);

    for (const pCode of def.permissions) {
      const pId = permMap.get(pCode);
      if (!pId) continue;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: pId } },
        update: {},
        create: { roleId: role.id, permissionId: pId },
      });
    }
  }

  // 3. Primary Church (~3,000 members) + Secondary tenant (for isolation verification)
  const church = await prisma.church.upsert({
    where: { slug: 'igreja-central-sede' },
    update: {},
    create: {
      name: 'Igreja Central Sede',
      slug: 'igreja-central-sede',
      document: '12.345.678/0001-90',
      timezone: 'America/Sao_Paulo',
      estimatedMembers: 3000,
      city: 'São Paulo',
      state: 'SP',
      country: 'BR',
      biometricEnabled: true,
    },
  });

  const churchB = await prisma.church.upsert({
    where: { slug: 'igreja-campus-norte' },
    update: {},
    create: {
      name: 'Igreja Campus Norte',
      slug: 'igreja-campus-norte',
      estimatedMembers: 650,
      city: 'Campinas',
      state: 'SP',
      country: 'BR',
      biometricEnabled: false,
    },
  });

  // 4. Users (dev credentials documented in README)
  const defaultPass = await bcrypt.hash('ChurchCount@2026!', 12);

  const upsertUser = async (email: string, fullName: string, roleCode: string, churchId: string | null) => {
    const user = await prisma.user.upsert({
      where: { email },
      update: { status: UserStatus.ACTIVE },
      create: { email, passwordHash: defaultPass, fullName, churchId, status: UserStatus.ACTIVE },
    });
    const roleId = roleMap.get(roleCode)!;
    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: user.id, roleId } },
      update: {},
      create: { userId: user.id, roleId },
    });
    return user;
  };

  await upsertUser('superadmin@churchcount.ai', 'Super Administrador', 'SUPER_ADMIN', null);
  await upsertUser('admin@igrejacentral.org.br', 'Mariana Costa', 'ADMIN', church.id);
  await upsertUser('pastor@igrejacentral.org.br', 'Pr. Carlos Eduardo', 'PASTOR', church.id);
  await upsertUser('operador@igrejacentral.org.br', 'Lucas Oliveira', 'OPERATOR', church.id);
  await upsertUser('tecnico@igrejacentral.org.br', 'Rafael Mendes', 'TECHNICIAN', church.id);
  await upsertUser('coordenador@igrejacentral.org.br', 'Fernanda Alves', 'MUSIC_COORDINATOR', church.id);
  const musicianUser = await upsertUser('musico@igrejacentral.org.br', 'Pedro Henrique', 'MUSICIAN', church.id);
  await upsertUser('admin@campusnorte.org.br', 'Admin Campus Norte', 'ADMIN', churchB.id);

  // 5. Two Entrances + Two IP Cameras (encrypted RTSP URLs)
  const entranceMain = await prisma.entrance.upsert({
    where: { churchId_code: { churchId: church.id, code: 'ENTRADA-PRINCIPAL' } },
    update: {},
    create: { churchId: church.id, name: 'Entrada Principal', code: 'ENTRADA-PRINCIPAL', description: 'Acesso principal pela avenida' },
  });
  const entranceSide = await prisma.entrance.upsert({
    where: { churchId_code: { churchId: church.id, code: 'ENTRADA-LATERAL' } },
    update: {},
    create: { churchId: church.id, name: 'Entrada Lateral (Estacionamento)', code: 'ENTRADA-LATERAL', description: 'Acesso pelo estacionamento coberto' },
  });

  const existingCam1 = await prisma.camera.findFirst({ where: { churchId: church.id, entranceId: entranceMain.id } });
  const camMain = existingCam1 ?? await prisma.camera.create({
    data: {
      churchId: church.id,
      entranceId: entranceMain.id,
      name: 'CAM-01 Entrada Principal',
      host: '192.168.10.21',
      port: 554,
      protocol: CameraProtocol.RTSP,
      rtspUrlEncrypted: encryptSecret('rtsp://camera_user:camera_pass@192.168.10.21:554/Streaming/Channels/101'),
      status: CameraStatus.ONLINE,
      resolution: '1920x1080',
      fps: 20,
      lastConnectionAt: new Date(),
      virtualLines: [
        { id: 'line-main-in', name: 'Linha Entrada Principal', p1: [0.1, 0.55], p2: [0.9, 0.55], inVector: [0, 1] },
      ],
      detectionZones: [
        { id: 'roi-main', name: 'Área útil porta principal', polygon: [[0.05, 0.2], [0.95, 0.2], [0.95, 0.95], [0.05, 0.95]] },
      ],
    },
  });

  const existingCam2 = await prisma.camera.findFirst({ where: { churchId: church.id, entranceId: entranceSide.id } });
  const camSide = existingCam2 ?? await prisma.camera.create({
    data: {
      churchId: church.id,
      entranceId: entranceSide.id,
      name: 'CAM-02 Entrada Lateral',
      host: '192.168.10.22',
      port: 554,
      protocol: CameraProtocol.RTSP,
      rtspUrlEncrypted: encryptSecret('rtsp://camera_user:camera_pass@192.168.10.22:554/Streaming/Channels/101'),
      status: CameraStatus.ONLINE,
      resolution: '1920x1080',
      fps: 20,
      lastConnectionAt: new Date(),
      virtualLines: [
        { id: 'line-side-in', name: 'Linha Entrada Lateral', p1: [0.15, 0.6], p2: [0.85, 0.6], inVector: [0, 1] },
      ],
    },
  });

  // 6. Instruments (10 required instruments)
  const instMap = new Map<string, string>();
  for (const inst of INSTRUMENTS) {
    const rec = await prisma.instrument.upsert({
      where: { churchId_code: { churchId: church.id, code: inst.code } },
      update: {},
      create: { churchId: church.id, ...inst },
    });
    instMap.set(inst.code, rec.id);
  }

  // 7. Services & Recurring Schedules (Sun 08:30, Sun 19:00, Wed 19:30)
  const ensureService = async (name: string, description: string, dayOfWeek: number, startTime: string, endTime: string) => {
    let svc = await prisma.service.findFirst({ where: { churchId: church.id, name } });
    if (!svc) {
      svc = await prisma.service.create({ data: { churchId: church.id, name, description } });
    }
    let sched = await prisma.serviceSchedule.findFirst({ where: { serviceId: svc.id, dayOfWeek, startTime } });
    if (!sched) {
      sched = await prisma.serviceSchedule.create({
        data: { churchId: church.id, serviceId: svc.id, dayOfWeek, startTime, endTime, countOpenBeforeMin: 45, countCloseAfterMin: 30, isRecurring: true },
      });
    }
    return { svc, sched };
  };

  const sunMorning = await ensureService('Culto da Manhã', 'Culto dominical matutino', 0, '08:30', '10:30');
  const sunEvening = await ensureService('Culto da Noite', 'Culto dominical de celebração', 0, '19:00', '21:00');
  await ensureService('Culto de Oração', 'Culto semanal de quarta-feira', 3, '19:30', '21:00');

  // 8. Two concrete sessions for immediate MVP verification
  const today = new Date();
  const dateOnly = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));

  let sessionMorning = await prisma.serviceSession.findFirst({
    where: { churchId: church.id, serviceId: sunMorning.svc.id, serviceDate: dateOnly },
  });
  if (!sessionMorning) {
    sessionMorning = await prisma.serviceSession.create({
      data: {
        churchId: church.id,
        serviceId: sunMorning.svc.id,
        scheduleId: sunMorning.sched.id,
        title: 'Culto da Manhã — Sessão MVP',
        serviceDate: dateOnly,
        scheduledStartAt: new Date(dateOnly.getTime() + 8.5 * 3600_000),
        scheduledEndAt: new Date(dateOnly.getTime() + 10.5 * 3600_000),
        countWindowStartAt: new Date(Date.now() - 3600_000),
        countWindowEndAt: new Date(Date.now() + 4 * 3600_000),
        actualOpenedAt: new Date(),
        status: ServiceSessionStatus.IN_PROGRESS,
        entrances: { create: [{ entranceId: entranceMain.id }, { entranceId: entranceSide.id }] },
        cameras: { create: [{ cameraId: camMain.id }, { cameraId: camSide.id }] },
      },
    });
  }

  let sessionEvening = await prisma.serviceSession.findFirst({
    where: { churchId: church.id, serviceId: sunEvening.svc.id, serviceDate: dateOnly },
  });
  if (!sessionEvening) {
    sessionEvening = await prisma.serviceSession.create({
      data: {
        churchId: church.id,
        serviceId: sunEvening.svc.id,
        scheduleId: sunEvening.sched.id,
        title: 'Culto da Noite — Sessão MVP',
        serviceDate: dateOnly,
        scheduledStartAt: new Date(dateOnly.getTime() + 19 * 3600_000),
        scheduledEndAt: new Date(dateOnly.getTime() + 21 * 3600_000),
        countWindowStartAt: new Date(Date.now() + 5 * 3600_000),
        countWindowEndAt: new Date(Date.now() + 9 * 3600_000),
        status: ServiceSessionStatus.SCHEDULED,
        entrances: { create: [{ entranceId: entranceMain.id }, { entranceId: entranceSide.id }] },
        cameras: { create: [{ cameraId: camMain.id }, { cameraId: camSide.id }] },
      },
    });
  }

  // 9. Staff Member: João Silva (exact example from spec!)
  // Scheduled & CONFIRMED in Morning → counted as STAFF
  // NOT scheduled in Evening → counted as ADULT
  let staffJoao = await prisma.staffMember.findFirst({ where: { churchId: church.id, fullName: 'João Silva' } });
  if (!staffJoao) {
    staffJoao = await prisma.staffMember.create({
      data: {
        churchId: church.id,
        fullName: 'João Silva',
        email: 'joao.silva@igrejacentral.org.br',
        phone: '(11) 99999-1001',
        department: 'Recepção',
        roleTitle: 'Recepcionista Líder',
        teamName: 'Equipe A',
        status: MemberStatus.ACTIVE,
        biometricAuthorized: true,
      },
    });
    const consent = await prisma.privacyConsent.create({
      data: {
        churchId: church.id,
        personType: PersonType.STAFF,
        personId: staffJoao.id,
        purpose: 'IDENTIFICACAO_ESCALA_CULTO',
        legalBasis: LegalBasis.CONSENT,
        version: '1.0',
      },
    });
    await prisma.biometricTemplate.create({
      data: {
        churchId: church.id,
        personType: PersonType.STAFF,
        personId: staffJoao.id,
        consentId: consent.id,
        modelVersion: 'demo-arcface-r100-v1',
        encryptedTemplate: encryptSecret(JSON.stringify(Array.from({ length: 16 }, (_, i) => Number((0.1 * (i + 1)).toFixed(4))))),
      },
    });
  }

  await prisma.staffSchedule.upsert({
    where: { serviceSessionId_staffMemberId: { serviceSessionId: sessionMorning.id, staffMemberId: staffJoao.id } },
    update: {},
    create: {
      churchId: church.id,
      serviceSessionId: sessionMorning.id,
      staffMemberId: staffJoao.id,
      assignedRole: 'Recepção Entrada Principal',
      status: ScheduleAssignmentStatus.CONFIRMED,
      confirmedAt: new Date(),
    },
  });

  await prisma.teamAttendance.upsert({
    where: {
      serviceSessionId_personType_personId: {
        serviceSessionId: sessionMorning.id,
        personType: PersonType.STAFF,
        personId: staffJoao.id,
      },
    },
    update: {},
    create: {
      churchId: church.id,
      serviceSessionId: sessionMorning.id,
      personType: PersonType.STAFF,
      personId: staffJoao.id,
      status: TeamAttendanceStatus.CONFIRMED,
      checkedInAt: new Date(),
      validatedBy: 'APP_CONFIRM',
    },
  });

  // 10. Musician: Pedro Henrique (linked to musico@igrejacentral.org.br)
  let musicianPedro = await prisma.musician.findFirst({ where: { churchId: church.id, userId: musicianUser.id } });
  if (!musicianPedro) {
    musicianPedro = await prisma.musician.create({
      data: {
        churchId: church.id,
        userId: musicianUser.id,
        fullName: 'Pedro Henrique',
        email: 'musico@igrejacentral.org.br',
        phone: '(11) 99999-2001',
        specialties: ['Arranjo', 'Direção Musical'],
        worshipTeam: 'Ministério Central',
        status: MemberStatus.ACTIVE,
        biometricAuthorized: false,
      },
    });
    await prisma.musicianInstrument.create({
      data: { musicianId: musicianPedro.id, instrumentId: instMap.get('ELECTRIC_GUITAR')!, isPrimary: true },
    });
    await prisma.musicianInstrument.create({
      data: { musicianId: musicianPedro.id, instrumentId: instMap.get('ACOUSTIC_GUITAR')!, isPrimary: false },
    });
  }

  await prisma.musicianSchedule.upsert({
    where: { serviceSessionId_musicianId: { serviceSessionId: sessionMorning.id, musicianId: musicianPedro.id } },
    update: {},
    create: {
      churchId: church.id,
      serviceSessionId: sessionMorning.id,
      musicianId: musicianPedro.id,
      instrumentId: instMap.get('ELECTRIC_GUITAR')!,
      isWorshipLeader: true,
      status: ScheduleAssignmentStatus.CONFIRMED,
      confirmedAt: new Date(),
    },
  });

  await prisma.teamAttendance.upsert({
    where: {
      serviceSessionId_personType_personId: {
        serviceSessionId: sessionMorning.id,
        personType: PersonType.MUSICIAN,
        personId: musicianPedro.id,
      },
    },
    update: {},
    create: {
      churchId: church.id,
      serviceSessionId: sessionMorning.id,
      personType: PersonType.MUSICIAN,
      personId: musicianPedro.id,
      status: TeamAttendanceStatus.CONFIRMED,
      checkedInAt: new Date(),
      validatedBy: 'APP_CONFIRM',
    },
  });

  console.log('✅ Seed concluído com sucesso!');
  console.log(`   Igreja Principal: ${church.name} (${church.id})`);
  console.log(`   Sessão Manhã (IN_PROGRESS): ${sessionMorning.id}`);
  console.log(`   Sessão Noite (SCHEDULED):   ${sessionEvening.id}`);
  console.log('   Usuários demo (senha: ChurchCount@2026!):');
  console.log('     superadmin@churchcount.ai | admin@igrejacentral.org.br | pastor@igrejacentral.org.br');
  console.log('     operador@igrejacentral.org.br | tecnico@igrejacentral.org.br | coordenador@igrejacentral.org.br | musico@igrejacentral.org.br');
}

main()
  .catch((err) => {
    console.error('❌ Erro no seed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
