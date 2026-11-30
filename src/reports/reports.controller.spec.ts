import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
<<<<<<< HEAD
=======
import { Reflector } from '@nestjs/core';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { ROLES_KEY } from '../common/constants/roles.constants.js';
>>>>>>> main
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

describe('ReportsController', () => {
  let controller: ReportsController;

  const reportsService = {
    create: vi.fn(),
<<<<<<< HEAD
    findMy: vi.fn(),
    findAll: vi.fn(),
    findOne: vi.fn(),
    resolve: vi.fn(),
    dismiss: vi.fn(),
=======
    findAll: vi.fn(),
    findOne: vi.fn(),
    accept: vi.fn(),
    reject: vi.fn(),
>>>>>>> main
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ReportsController],
<<<<<<< HEAD
      providers: [{ provide: ReportsService, useValue: reportsService }],
=======
      providers: [
        { provide: ReportsService, useValue: reportsService },
        Reflector,
      ],
>>>>>>> main
    }).compile();

    controller = module.get<ReportsController>(ReportsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

<<<<<<< HEAD
  it('passes the JWT reporter id to create', () => {
    const dto = { propertyId: '64b64c5f2f1a2b3c4d5e6f70', reason: 'scam' };
    const request = { user: { id: 'user-1', role: 'user' } };

    void controller.create(dto, request);

    expect(reportsService.create).toHaveBeenCalledWith(dto, 'user-1');
  });

  it('passes the JWT user id to findMy', () => {
    const request = { user: { id: 'user-1' } };

    void controller.findMy({ page: 1, limit: 10 } as never, request);

    expect(reportsService.findMy).toHaveBeenCalledWith('user-1', {
      page: 1,
      limit: 10,
    });
  });

  it('delegates admin actions with the requesting user', () => {
    const request = { user: { id: 'admin-1', role: 'admin' } };

    void controller.findAll({ page: 1, limit: 10 } as never);
    void controller.findOne('report-1', request);
    void controller.resolve('report-1', request);
    void controller.dismiss('report-1', request);

    expect(reportsService.findAll).toHaveBeenCalled();
    expect(reportsService.findOne).toHaveBeenCalledWith('report-1', request.user);
    expect(reportsService.resolve).toHaveBeenCalledWith('report-1', request.user);
    expect(reportsService.dismiss).toHaveBeenCalledWith('report-1', request.user);
=======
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
>>>>>>> main
  });
});
