import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { ContactRequestsController } from './contact-requests.controller.js';
import { ContactRequestsService } from './contact-requests.service.js';

describe('ContactRequestsController', () => {
  let controller: ContactRequestsController;

  const contactRequestsService = {
    create: vi.fn(),
    findMy: vi.fn(),
    findOne: vi.fn(),
    markContacted: vi.fn(),
    confirm: vi.fn(),
    cancel: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ContactRequestsController],
      providers: [
        {
          provide: ContactRequestsService,
          useValue: contactRequestsService,
        },
      ],
    }).compile();

    controller = module.get<ContactRequestsController>(
      ContactRequestsController,
    );
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
