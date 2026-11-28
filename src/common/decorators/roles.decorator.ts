import { SetMetadata } from '@nestjs/common';
import { ROLES_KEY, type Role } from '../constants/roles.constants.js';

export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
