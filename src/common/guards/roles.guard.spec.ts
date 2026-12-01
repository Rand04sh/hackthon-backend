
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard.js';
import { ROLES } from '../constants/roles.constants.js';

describe('RolesGuard', () => {
  let guard: RolesGuard;
  const reflector = {
    getAllAndOverride: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    guard = new RolesGuard(reflector as unknown as Reflector);
    reflector.getAllAndOverride.mockReturnValue([ROLES.ADMIN]);
  });

  function createContext(role: string): ExecutionContext {
    return {
      getHandler: vi.fn(),
      getClass: vi.fn(),
      switchToHttp: () => ({
        getRequest: () => ({
          user: { role },
        }),
      }),
    } as unknown as ExecutionContext;
  }

  it('allows an admin user', () => {
    const result = guard.canActivate(createContext(ROLES.ADMIN));

    expect(result).toBe(true);
  });

  it('blocks a normal user', () => {
    const result = guard.canActivate(createContext(ROLES.SEEKER));

    expect(result).toBe(false);
  });

  it('blocks requests without a user', () => {
    const context = {
      getHandler: vi.fn(),
      getClass: vi.fn(),
      switchToHttp: () => ({
        getRequest: () => ({
          user: undefined,
        }),
      }),
    } as unknown as ExecutionContext;

    const result = guard.canActivate(context);

    expect(result).toBe(false);
  });

  it('allows access when no roles are required', () => {
    reflector.getAllAndOverride.mockReturnValue([]);

    const result = guard.canActivate(createContext(ROLES.SEEKER));

    expect(result).toBe(true);
  });
});
