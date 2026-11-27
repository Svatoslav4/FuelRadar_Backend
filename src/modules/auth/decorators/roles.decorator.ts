import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiUnauthorizedResponse } from '@nestjs/swagger';
import type { UserRole } from '@prisma/client';
import { JwtAuthGuard } from '../guards/jwt-auth.guards.js';
import { RolesGuard } from '../guards/roles.guard.js';

export const ROLES_KEY = 'roles';

export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

/**
 * Requires a valid access token. Pass roles to also restrict by role,
 * e.g. `@Auth(UserRole.ADMIN)`.
 */
export function Auth(...roles: UserRole[]) {
  return applyDecorators(
    Roles(...roles),
    UseGuards(JwtAuthGuard, RolesGuard),
    ApiBearerAuth(),
    ApiUnauthorizedResponse({ description: 'Missing or invalid access token' }),
    ...(roles.length ? [ApiForbiddenResponse({ description: 'Insufficient permissions' })] : []),
  );
}
