import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { Reflector } from '@nestjs/core';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { ROLES_KEY } from '../common/constants/roles.constants.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

describe('ReportsController', () => {
  let controller: ReportsController;

  const reportsService = {
    create: vi.fn(),
    findAll: vi.fn(),
    findOne: vi.fn(),
    accept: vi.fn(),
    reject: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ReportsController],
      providers: [
        { provide: ReportsService, useValue: reportsService },
        Reflector,
      ],
    }).compile();

    controller = module.get<ReportsController>(ReportsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('passes the JWT user id to create, never the body', () => {
    const dto = { propertyId: 'p1', reason: 'OTHER' as const };
    void controller.create(dto, { user: { id: 'u1' } });
    expect(reportsService.create).toHaveBeenCalledWith(dto, 'u1');
  });

  it('passes the request user to admin endpoints', () => {
    const user = { id: 'admin1', role: 'admin' };
    void controller.findAll({} as never, { user });
    expect(reportsService.findAll).toHaveBeenCalledWith({}, user);
    void controller.accept('r1', { action: 'HIDE' }, { user });
    expect(reportsService.accept).toHaveBeenCalledWith('r1', user, {
      action: 'HIDE',
    });
    void controller.reject('r1', {}, { user });
    expect(reportsService.reject).toHaveBeenCalledWith('r1', user, {});
  });

  it('restricts review endpoints to the admin role', () => {
    const reflector = new Reflector();
    const adminMethods = [
      // oxlint-disable-next-line typescript/unbound-method
      controller.findAll,
      // oxlint-disable-next-line typescript/unbound-method
      controller.findOne,
      // oxlint-disable-next-line typescript/unbound-method
      controller.accept,
      // oxlint-disable-next-line typescript/unbound-method
      controller.reject,
    ];
    for (const handler of adminMethods) {
      expect(reflector.get(ROLES_KEY, handler)).toEqual(['admin']);
    }
    // oxlint-disable-next-line typescript/unbound-method
    expect(reflector.get(ROLES_KEY, controller.create)).toBeUndefined();
  });

  it('is protected by JwtAuthGuard', () => {
    const guards = Reflect.getMetadata('__guards__', ReportsController);
    expect(guards).toContain(JwtAuthGuard);
  });
});
