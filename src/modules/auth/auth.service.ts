import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { User } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { RefreshTokenService } from './refresh-token.service.js';
import type { JwtPayload } from './types/jwt.types.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly refreshTokenService: RefreshTokenService,
  ) {}

  private toPublicUser(user: User) {
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstname,
      lastName: user.lastname,
      role: user.role,
      createdAt: user.createdAt,
    };
  }

  private async issueTokens(user: User) {
    const payload: JwtPayload = { sub: user.id, email: user.email, role: user.role };

    const accessToken = await this.jwtService.signAsync(payload);
    const refreshToken = await this.refreshTokenService.create(user.id);

    return { accessToken, refreshToken };
  }

  async register(dto: RegisterDto) {
    const email = dto.email.toLowerCase().trim();

    const existingUser = await this.prisma.user.findUnique({ where: { email } });

    if (existingUser) {
      throw new ConflictException('User with this email already exists');
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);

    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        firstname: dto.firstName,
        lastname: dto.lastName,
      },
    });

    return {
      user: this.toPublicUser(user),
      ...(await this.issueTokens(user)),
    };
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase().trim() },
    });

    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password');
    }

    return {
      user: this.toPublicUser(user),
      ...(await this.issueTokens(user)),
    };
  }

  /**
   * Rotates the refresh token: the old one is revoked and a new pair is issued.
   * A revoked token being reused is treated as theft and every session of that user is closed.
   */
  async refresh(refreshToken: string) {
    const storedToken = await this.refreshTokenService.findByToken(refreshToken);

    if (!storedToken) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    if (storedToken.revokedAt) {
      await this.refreshTokenService.revokeAllForUser(storedToken.userId);
      throw new UnauthorizedException('Refresh token has been revoked');
    }

    if (storedToken.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token has expired');
    }

    const user = await this.prisma.user.findUnique({ where: { id: storedToken.userId } });

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    // The checks above read a snapshot; this is the atomic step. Losing the race means the same
    // token was used twice at once, which is handled like any other reuse.
    if (!(await this.refreshTokenService.consume(storedToken.id))) {
      await this.refreshTokenService.revokeAllForUser(storedToken.userId);
      throw new UnauthorizedException('Refresh token has been revoked');
    }

    return this.issueTokens(user);
  }

  async logout(refreshToken: string) {
    await this.refreshTokenService.revoke(refreshToken);

    return { message: 'Logged out successfully' };
  }

  async logoutAll(userId: string) {
    await this.refreshTokenService.revokeAllForUser(userId);

    return { message: 'Logged out from all devices' };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return this.toPublicUser(user);
  }
}
