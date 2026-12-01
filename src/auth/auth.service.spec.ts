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
    it('delegates user creation to UsersService and returns token + user', async () => {
      const created = {
        _id: 'u1',
        name: 'Awa',
        email: 'awa@example.com',
        role: 'seeker',
        status: 'active',
      };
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
      expect(result.accessToken).toBe('signed-token');
      expect(result.user).toEqual({
        id: 'u1',
        name: 'Awa',
        email: 'awa@example.com',
        role: 'seeker',
        status: 'active',
      });
      expect(jwtService.signAsync).toHaveBeenCalledWith({
        sub: 'u1',
        email: 'awa@example.com',
        role: 'seeker',
      });
    });

    it('normalizes a legacy user role to seeker in the response', async () => {
      usersService.create.mockResolvedValue({
        _id: 'u1',
        name: 'Awa',
        email: 'awa@example.com',
        role: 'user',
      });

      const result = await service.register({
        name: 'Awa',
        email: 'awa@example.com',
        password: 'password123',
      });

      expect(result.user.role).toBe('seeker');
    });
  });

  describe('login', () => {
    const loginDto = { email: 'awa@example.com', password: 'password123' };

    it('returns an access token and user for valid credentials', async () => {
      usersService.findByEmail.mockResolvedValue({
        _id: 'u1',
        name: 'Awa',
        email: 'awa@example.com',
        role: 'seeker',
        status: 'active',
        password: hashedPassword,
      });

      const result = await service.login(loginDto);

      expect(result.accessToken).toBe('signed-token');
      expect(result.user).toEqual({
        id: 'u1',
        name: 'Awa',
        email: 'awa@example.com',
        role: 'seeker',
        status: 'active',
      });
      expect(jwtService.signAsync).toHaveBeenCalledWith({
        sub: 'u1',
        email: 'awa@example.com',
        role: 'seeker',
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
        name: 'Awa',
        email: 'awa@example.com',
        role: 'seeker',
        password: hashedPassword,
      });

      await expect(
        service.login({ ...loginDto, password: 'wrong-password' }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });

    it('rejects a soft-deleted account', async () => {
      usersService.findByEmail.mockResolvedValue({
        _id: 'u1',
        email: 'awa@example.com',
        role: 'seeker',
        password: hashedPassword,
        deletedAt: new Date(),
      });

      await expect(service.login(loginDto)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });

    it('rejects a suspended account', async () => {
      usersService.findByEmail.mockResolvedValue({
        _id: 'u1',
        email: 'awa@example.com',
        role: 'seeker',
        status: 'suspended',
        password: hashedPassword,
      });

      await expect(service.login(loginDto)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });
  });
});
