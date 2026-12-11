import { ReviewStatus, UserRole } from '@prisma/client';

export interface JwtAccessPayload {
  sub: string;
  sid: string;
  role: UserRole;
  iss?: string;
  aud?: string;
  iat?: number;
  exp?: number;
}

export interface AuthenticatedUser {
  userId: string;
  sid: string;
  role: UserRole;
  email: string;
  fullName: string;
  residentStatus?: ReviewStatus | null;
}
