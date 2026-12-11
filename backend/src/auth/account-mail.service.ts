import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AccountCodePurpose } from '@prisma/client';

@Injectable()
export class AccountMailService {
  constructor(private readonly config: ConfigService) {}

  async sendCode(to: string, purpose: AccountCodePurpose, code: string): Promise<void> {
    const verify = purpose === AccountCodePurpose.VERIFY_EMAIL;
    const subject = verify ? 'SecurePark · Xác minh email' : 'SecurePark · Đặt lại mật khẩu';
    const text = `Mã của bạn: ${code}\n\nMã hết hạn sau 30 phút và chỉ dùng một lần. Nếu bạn không yêu cầu mã này, hãy bỏ qua thư.`;
    const nodeEnv = this.config.get<string>('NODE_ENV');
    if (nodeEnv === 'test') {
      throw new ServiceUnavailableException('External email delivery is disabled during tests.');
    }
    const mode = this.config.get<string>(
      'MAIL_TRANSPORT',
      nodeEnv === 'development' ? 'mailpit' : 'disabled',
    );
    let response: Response;
    if (mode === 'mailpit' && nodeEnv !== 'production') {
      const origin = this.config.get<string>('MAILPIT_URL', 'http://127.0.0.1:8025');
      response = await fetch(new URL('/api/v1/send', origin), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          From: { Name: 'SecurePark', Email: 'no-reply@securepark.test' },
          To: [{ Email: to }],
          Subject: subject,
          Text: text,
        }),
        signal: AbortSignal.timeout(5_000),
      });
    } else if (mode === 'resend') {
      const apiKey = this.config.get<string>('RESEND_API_KEY');
      const from = this.config.get<string>('MAIL_FROM');
      if (!apiKey || !from) {
        throw new ServiceUnavailableException('Email delivery is not configured.');
      }
      response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ from, to: [to], subject, text }),
        signal: AbortSignal.timeout(5_000),
      });
    } else {
      throw new ServiceUnavailableException('Email delivery is not configured.');
    }
    await response.body?.cancel();
    if (!response.ok) {
      throw new ServiceUnavailableException('Email delivery failed.');
    }
  }
}
