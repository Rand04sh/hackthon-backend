import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { ROLES_KEY, ROLES } from '../constants/roles.constants.js';
import { RolesGuard } from './roles.guard.js';

function mockContext(user?: { role: string }): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  let guard: RolesGuard;
  const reflector = { getAllAndOverride: vi.fn() };

  beforeEach(async () => {
    vi.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RolesGuard,
        { provide: Reflector, useValue: reflector },
      ],
    }).compile();

    guard = module.get<RolesGuard>(RolesGuard);
  });

  it('allows access when no roles are required', () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);

    expect(guard.canActivate(mockContext())).toBe(true);
    expect(reflector.getAllAndOverride).toHaveBeenCalledWith(ROLES_KEY, [
      expect.anything(),
      expect.anything(),
    ]);
  });

  it('allows a user whose role is required', () => {
    reflector.getAllAndOverride.mockReturnValue([ROLES.ADMIN]);

    expect(
      guard.canActivate(mockContext({ role: ROLES.ADMIN })),
    ).toBe(true);
  });

  it('denies a user whose role is not required', () => {
    reflector.getAllAndOverride.mockReturnValue([ROLES.ADMIN]);

    expect(guard.canActivate(mockContext({ role: ROLES.USER }))).toBe(false);
  });

  it('denies unauthenticated requests', () => {
    reflector.getAllAndOverride.mockReturnValue([ROLES.USER]);

    expect(guard.canActivate(mockContext())).toBe(false);
  });
});
