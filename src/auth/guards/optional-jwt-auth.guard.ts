import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/**
 * Authenticates the request when a valid JWT is present but never rejects —
 * anonymous callers proceed with `request.user` unset. Used by endpoints
 * that are public for active resources yet need the caller's role (e.g. admin
 * access to historical records of soft-deleted resources).
 */
@Injectable()
export class OptionalJwtAuthGuard extends AuthGuard('jwt') {
  handleRequest<TUser = any>(_err: unknown, user: TUser): TUser {
    return (user || null) as TUser;
  }
}
