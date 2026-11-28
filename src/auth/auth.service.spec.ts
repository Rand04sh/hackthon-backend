import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { UnauthorizedException } from '@nestjs/common';
import { vi } from 'vitest';
import { hashPassword } from '../common/utils/password.util.js';
import { UsersService } from '../users/users.service.js';
import { AuthService } from './auth.service.js';

describe('AuthService', () => {
  let service: AuthService;
  const usersService = { create: vi.fn(), findByEmail: vi.fn() };
  const jwtService = { signAsync: vi.fn() };
  let hashedPassword: string;

  beforeAll(async () => {
    hashedPassword = await hashPassword('password123');
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    jwtService.signAsync.mockResolvedValue('signed-token');
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: usersService },
        { provide: JwtService, useValue: jwtService },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  describe('register', () => {
    it('delegates user creation to UsersService', async () => {
      const created = { _id: 'u1', email: 'awa@example.com' };
      usersService.create.mockResolvedValue(created);

      const result = await service.register({
        name: 'Awa',
        email: 'awa@example.com',
        password: 'password123',
      });

      expect(usersService.create).toHaveBeenCalledWith({
        name: 'Awa',
        email: 'awa@example.com',
        password: 'password123',
      });
      expect(result).toBe(created);
    });
  });

  describe('login', () => {
    const loginDto = { email: 'awa@example.com', password: 'password123' };

    it('returns an access token for valid credentials', async () => {
      usersService.findByEmail.mockResolvedValue({
        _id: 'u1',
        email: 'awa@example.com',
        role: 'user',
        password: hashedPassword,
      });

      const result = await service.login(loginDto);

      expect(result).toEqual({ accessToken: 'signed-token' });
      expect(jwtService.signAsync).toHaveBeenCalledWith({
        sub: 'u1',
        email: 'awa@example.com',
        role: 'user',
      });
    });

    it('rejects an unknown email', async () => {
      usersService.findByEmail.mockResolvedValue(null);

      await expect(service.login(loginDto)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });

    it('rejects a wrong password', async () => {
      usersService.findByEmail.mockResolvedValue({
        _id: 'u1',
        email: 'awa@example.com',
        role: 'user',
        password: hashedPassword,
      });

      await expect(
        service.login({ ...loginDto, password: 'wrong-password' }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });
  });
});
