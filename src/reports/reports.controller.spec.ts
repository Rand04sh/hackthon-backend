import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

describe('ReportsController', () => {
  let controller: ReportsController;

  const reportsService = {
    create: vi.fn(),
    findMy: vi.fn(),
    findAll: vi.fn(),
    findOne: vi.fn(),
    resolve: vi.fn(),
    dismiss: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ReportsController],
      providers: [{ provide: ReportsService, useValue: reportsService }],
    }).compile();

    controller = module.get<ReportsController>(ReportsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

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
  });
});
