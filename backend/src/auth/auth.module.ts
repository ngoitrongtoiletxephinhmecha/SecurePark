import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { UsersModule } from '../users/users.module';
import { AccountAccessService } from './account-access.service';
import { AccountMailService } from './account-mail.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtStrategy } from './strategies/jwt.strategy';

@Module({
  imports: [
    UsersModule,
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        secret: configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
        signOptions: {
          issuer: configService.get<string>('JWT_ISSUER', 'securepark-api'),
          audience: configService.get<string>('JWT_AUDIENCE', 'securepark-mobile'),
          expiresIn: configService.get<string>('JWT_ACCESS_EXPIRES_IN', '15m') as never,
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy, AccountAccessService, AccountMailService],
  exports: [AuthService, JwtModule],
})
export class AuthModule {}
