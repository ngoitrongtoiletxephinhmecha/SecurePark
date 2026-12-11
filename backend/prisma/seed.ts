import {
  AlertStatus,
  ParkingStatus,
  ReviewStatus,
  PrismaClient,
  SecurityEventType,
  SecuritySeverity,
  UserRole,
  UserStatus,
  VehicleType,
} from '@prisma/client';
import { Algorithm, hash as hashArgon2 } from '@node-rs/argon2';
import { createCipheriv, randomBytes, randomUUID } from 'node:crypto';
import { DEMO_ACCOUNT_EMAILS } from '../src/auth/demo-accounts';
import { normalizeEmail, normalizeLicensePlate } from '../src/common/utils/normalization.util';

const prisma = new PrismaClient();

function encryptDemoPhone(phone: string, userId: string): string {
  const activeKeyId = process.env.AES_ACTIVE_KEY_ID;
  const keysJson = process.env.AES_KEYS_JSON;
  if (!activeKeyId || !keysJson) {
    throw new Error('AES_ACTIVE_KEY_ID and AES_KEYS_JSON must be set before running seed.');
  }

  const keyMap = JSON.parse(keysJson) as Record<string, string>;
  const keyB64 = keyMap[activeKeyId];
  if (!keyB64) {
    throw new Error(`Active AES key "${activeKeyId}" not found in AES_KEYS_JSON.`);
  }

  const key = Buffer.from(keyB64, 'base64');
  const iv = randomBytes(12); // 96-bit nonce
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(`user:${userId}:phone`, 'utf8'));

  const encrypted = Buffer.concat([cipher.update(phone, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag(); // 128-bit tag

  return `v1:${activeKeyId}:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

async function upsertDemoUser(params: {
  email: string;
  fullName: string;
  role: UserRole;
  phone: string;
  passwordHash: string;
}) {
  const normalizedEmail = normalizeEmail(params.email);
  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  const userId = existing?.id ?? randomUUID();
  const phoneEncrypted = encryptDemoPhone(params.phone, userId);

  return prisma.user.upsert({
    where: { email: normalizedEmail },
    update: {
      fullName: params.fullName,
      role: params.role,
      status: UserStatus.ACTIVE,
      passwordHash: params.passwordHash,
      phoneEncrypted,
    },
    create: {
      id: userId,
      email: normalizedEmail,
      fullName: params.fullName,
      role: params.role,
      status: UserStatus.ACTIVE,
      passwordHash: params.passwordHash,
      phoneEncrypted,
    },
  });
}

async function ensureActiveVehicle(params: {
  userId: string;
  licensePlateRaw: string;
  vehicleType: VehicleType;
  brand: string;
  color: string;
}) {
  const licensePlateNormalized = normalizeLicensePlate(params.licensePlateRaw);
  const existing = await prisma.vehicle.findFirst({
    where: {
      licensePlateNormalized,
      archivedAt: null,
    },
  });

  if (existing) {
    return existing;
  }

  return prisma.vehicle.create({
    data: {
      userId: params.userId,
      licensePlateRaw: params.licensePlateRaw,
      licensePlateNormalized,
      vehicleType: params.vehicleType,
      brand: params.brand,
      color: params.color,
      reviewStatus: ReviewStatus.APPROVED,
    },
  });
}

async function main(): Promise<void> {
  const demoPassword = process.env.SEED_DEMO_PASSWORD;
  if (!demoPassword || demoPassword.trim().length < 8) {
    throw new Error('SEED_DEMO_PASSWORD environment variable (min 8 chars) is required for seed.');
  }

  const passwordHash = await hashArgon2(demoPassword, {
    algorithm: Algorithm.Argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });

  const admin = await upsertDemoUser({
    email: DEMO_ACCOUNT_EMAILS.ADMIN,
    fullName: 'Nguyen Van Admin',
    role: UserRole.ADMIN,
    phone: '+84901000001',
    passwordHash,
  });

  const staff = await upsertDemoUser({
    email: DEMO_ACCOUNT_EMAILS.STAFF,
    fullName: 'Tran Van Staff',
    role: UserRole.STAFF,
    phone: '+84901000002',
    passwordHash,
  });

  const customer = await upsertDemoUser({
    email: DEMO_ACCOUNT_EMAILS.CUSTOMER,
    fullName: 'Le Thi Customer',
    role: UserRole.CUSTOMER,
    phone: '+84901000003',
    passwordHash,
  });

  const customer2 = await upsertDemoUser({
    email: 'customer2@securepark.test',
    fullName: 'Pham Minh Resident',
    role: UserRole.CUSTOMER,
    phone: '+84901000004',
    passwordHash,
  });

  const vehicle1 = await ensureActiveVehicle({
    userId: customer.id,
    licensePlateRaw: '59A1-12345',
    vehicleType: VehicleType.MOTORBIKE,
    brand: 'Honda AirBlade',
    color: 'Black',
  });

  await ensureActiveVehicle({
    userId: customer.id,
    licensePlateRaw: '59B2-67890',
    vehicleType: VehicleType.MOTORBIKE,
    brand: 'Yamaha Exciter',
    color: 'Blue',
  });

  await ensureActiveVehicle({
    userId: customer2.id,
    licensePlateRaw: '51G1-99988',
    vehicleType: VehicleType.CAR,
    brand: 'Toyota Vios',
    color: 'White',
  });

  // Seed one completed session and one active PARKING session for vehicle1 if none exist yet.
  const existingSessionsCount = await prisma.parkingSession.count({
    where: { vehicleId: vehicle1.id },
  });

  if (existingSessionsCount === 0) {
    const yesterdayIn = new Date(Date.now() - 26 * 60 * 60 * 1000);
    const yesterdayOut = new Date(Date.now() - 18 * 60 * 60 * 1000);

    await prisma.parkingSession.create({
      data: {
        vehicleId: vehicle1.id,
        customerId: customer.id,
        staffInId: staff.id,
        staffOutId: staff.id,
        licensePlateAtCheckIn: vehicle1.licensePlateNormalized,
        checkInAt: yesterdayIn,
        checkOutAt: yesterdayOut,
        status: ParkingStatus.COMPLETED,
      },
    });

    await prisma.parkingSession.create({
      data: {
        vehicleId: vehicle1.id,
        customerId: customer.id,
        staffInId: staff.id,
        licensePlateAtCheckIn: vehicle1.licensePlateNormalized,
        checkInAt: new Date(Date.now() - 30 * 60 * 1000),
        status: ParkingStatus.PARKING,
      },
    });
  }

  const existingLogsCount = await prisma.securityLog.count();
  if (existingLogsCount === 0) {
    await prisma.securityLog.createMany({
      data: [
        {
          userId: admin.id,
          eventType: SecurityEventType.LOGIN_SUCCESS,
          severity: SecuritySeverity.INFO,
          ipAddress: '127.0.0.1',
          requestId: 'seed-req-001',
          metadata: { role: 'ADMIN', source: 'seed' },
          description: 'Initial admin account baseline login recorded during seed.',
        },
        {
          userId: staff.id,
          eventType: SecurityEventType.CHECK_IN_SUCCESS,
          severity: SecuritySeverity.INFO,
          ipAddress: '127.0.0.1',
          requestId: 'seed-req-002',
          metadata: { licensePlate: vehicle1.licensePlateNormalized, source: 'seed' },
          description: 'Seeded active parking check-in for vehicle 59A112345.',
        },
      ],
    });
  }

  const existingAlertsCount = await prisma.securityAlert.count();
  if (existingAlertsCount === 0) {
    await prisma.securityAlert.create({
      data: {
        alertType: 'LOGIN_BRUTE_FORCE_THRESHOLD',
        severity: SecuritySeverity.WARNING,
        title: 'Demo Baseline Security Alert',
        description:
          'Sample aggregated alert created during initial database seed for dashboard readiness.',
        dedupeKey: 'SEED_BASELINE_ALERT',
        eventCount: 1,
        status: AlertStatus.ACKNOWLEDGED,
        handledById: admin.id,
        handledAt: new Date(),
        resolutionNote: 'Baseline seed verification complete.',
      },
    });
  }

  console.log('Seed completed:', {
    users: [admin.email, staff.email, customer.email, customer2.email],
    vehicles: ['59A1-12345', '59B2-67890', '51G1-99988'],
  });
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
