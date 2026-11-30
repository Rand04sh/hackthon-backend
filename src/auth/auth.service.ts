import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { normalizeRole } from '../common/constants/roles.constants.js';
import { comparePassword } from '../common/utils/password.util.js';
import { UsersService } from '../users/users.service.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
  ) {}

  async register(registerDto: RegisterDto) {
    const user = await this.usersService.create(registerDto);
    const role = normalizeRole(user.role);
    const payload = {
      sub: user._id.toString(),
      email: user.email,
      role,
    };

    return {
      accessToken: await this.jwtService.signAsync(payload),
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role,
        status: user.status ?? 'active',
      },
    };
  }

  async login(loginDto: LoginDto) {
    const user = await this.usersService.findByEmail(loginDto.email);
    const passwordMatches =
      user?.password &&
      (await comparePassword(loginDto.password, user.password));

    if (!user || user.deletedAt || !passwordMatches) {
      throw new UnauthorizedException('Invalid credentials');
    }
    if (user.status === 'suspended') {
      throw new UnauthorizedException('This account has been suspended');
    }

    const role = normalizeRole(user.role);
    const payload = {
      sub: user._id.toString(),
      email: user.email,
      role,
    };

    return {
      accessToken: await this.jwtService.signAsync(payload),
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role,
        status: user.status ?? 'active',
      },
    };
  }
}
