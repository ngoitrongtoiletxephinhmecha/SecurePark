import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import { createConnection } from 'node:net';

export interface ThrottlerStorageRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

export interface RateLimitBackendStatus {
  backend: 'redis' | 'memory';
  redisConfigured: boolean;
  lastFallbackReason: string | null;
}

interface ParsedRedisEndpoint {
  host: string;
  port: number;
  password?: string;
  db?: number;
}

/**
 * Encodes a Redis command array in RESP2 wire format.
 */
export function encodeRespCommand(args: Array<string | number>): string {
  const parts = [`*${args.length}\r\n`];
  for (const arg of args) {
    const str = String(arg);
    parts.push(`$${Buffer.byteLength(str, 'utf8')}\r\n${str}\r\n`);
  }
  return parts.join('');
}

/**
 * Parses a single RESP2 reply line (`+OK`, `:123`, `$len\r\n...`, `-ERR ...`).
 */
export function parseRespReply(raw: string): string | number | null {
  if (!raw || raw.length < 3) {
    throw new Error('Empty RESP reply from Redis.');
  }
  const prefix = raw[0];
  const firstCrLf = raw.indexOf('\r\n');
  if (firstCrLf === -1) {
    throw new Error('Incomplete RESP reply from Redis.');
  }
  const header = raw.slice(1, firstCrLf);

  if (prefix === '-') {
    throw new Error(`Redis error: ${header}`);
  }
  if (prefix === '+') {
    return header;
  }
  if (prefix === ':') {
    return Number.parseInt(header, 10);
  }
  if (prefix === '$') {
    const length = Number.parseInt(header, 10);
    if (length < 0) {
      return null;
    }
    return raw.slice(firstCrLf + 2, firstCrLf + 2 + length);
  }
  throw new Error(`Unsupported RESP reply prefix "${prefix}".`);
}

function parseRedisUrl(rawUrl: string): ParsedRedisEndpoint {
  const url = new URL(rawUrl);
  const host = url.hostname || '127.0.0.1';
  const port = url.port ? Number.parseInt(url.port, 10) : 6379;
  const password = url.password ? decodeURIComponent(url.password) : undefined;
  const dbPath = url.pathname?.replace(/^\//, '');
  const db = dbPath ? Number.parseInt(dbPath, 10) : undefined;
  return { host, port, password, db: Number.isFinite(db) ? db : undefined };
}

/**
 * Sends a pipelined batch of RESP2 commands over a short-lived TCP socket with strict timeout.
 * Zero external runtime dependencies; safe for multi-instance distributed rate limiting.
 */
async function sendRedisPipeline(
  endpoint: ParsedRedisEndpoint,
  commands: Array<Array<string | number>>,
  timeoutMs = 1500,
): Promise<Array<string | number | null>> {
  const fullCommands: Array<Array<string | number>> = [];
  if (endpoint.password) {
    fullCommands.push(['AUTH', endpoint.password]);
  }
  if (endpoint.db !== undefined && endpoint.db > 0) {
    fullCommands.push(['SELECT', endpoint.db]);
  }
  const prefixCount = fullCommands.length;
  fullCommands.push(...commands);

  const payload = fullCommands.map((cmd) => encodeRespCommand(cmd)).join('');

  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: endpoint.host, port: endpoint.port });
    let buffer = '';
    const replies: Array<string | number | null> = [];
    let settled = false;

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) {
        reject(err);
      } else {
        resolve(replies.slice(prefixCount));
      }
    };

    socket.setTimeout(timeoutMs, () => {
      finish(new Error(`Redis socket timed out after ${timeoutMs}ms`));
    });

    socket.on('error', (err) => finish(err));

    socket.on('connect', () => {
      socket.write(payload);
    });

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      while (buffer.length > 0 && replies.length < fullCommands.length) {
        const crlf = buffer.indexOf('\r\n');
        if (crlf === -1) break;

        const prefix = buffer[0];
        if (prefix === '$') {
          const len = Number.parseInt(buffer.slice(1, crlf), 10);
          if (len < 0) {
            replies.push(null);
            buffer = buffer.slice(crlf + 2);
            continue;
          }
          const frameEnd = crlf + 2 + len + 2;
          if (buffer.length < frameEnd) break;
          replies.push(buffer.slice(crlf + 2, crlf + 2 + len));
          buffer = buffer.slice(frameEnd);
          continue;
        }

        const line = buffer.slice(0, crlf + 2);
        buffer = buffer.slice(crlf + 2);
        try {
          replies.push(parseRespReply(line));
        } catch (err) {
          finish(err as Error);
          return;
        }
      }

      if (replies.length >= fullCommands.length) {
        finish();
      }
    });
  });
}

/**
 * Distributed NestJS ThrottlerStorage backed by Redis when `REDIS_URL` is configured,
 * with automatic fail-open fallback to in-memory `ThrottlerStorageService` for single-node dev.
 */
@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private readonly redisEndpoint: ParsedRedisEndpoint | null;
  private lastFallbackReason: string | null = null;
  private lastWarnAt = 0;

  constructor(
    configService: ConfigService,
    private readonly memoryFallback: ThrottlerStorageService,
  ) {
    const rawRedisUrl = configService.get<string>('REDIS_URL')?.trim();
    if (rawRedisUrl) {
      try {
        this.redisEndpoint = parseRedisUrl(rawRedisUrl);
        this.logger.log(
          `Distributed Redis rate-limit storage enabled (${this.redisEndpoint.host}:${this.redisEndpoint.port}).`,
        );
      } catch (err) {
        this.redisEndpoint = null;
        this.lastFallbackReason = `Invalid REDIS_URL: ${(err as Error).message}`;
        this.logger.warn(`${this.lastFallbackReason}. Falling back to in-memory throttler.`);
      }
    } else {
      this.redisEndpoint = null;
    }
  }

  getBackendStatus(): RateLimitBackendStatus {
    return {
      backend: this.redisEndpoint && !this.lastFallbackReason ? 'redis' : 'memory',
      redisConfigured: Boolean(this.redisEndpoint),
      lastFallbackReason: this.lastFallbackReason,
    };
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    if (!this.redisEndpoint) {
      return this.memoryFallback.increment(key, ttl, limit, blockDuration, throttlerName);
    }

    const hitKey = `securepark:rl:${throttlerName}:${key}`;
    const blockKey = `${hitKey}:blocked`;

    try {
      const [blockPttlRaw, totalHitsRaw, pttlRaw] = await sendRedisPipeline(this.redisEndpoint, [
        ['PTTL', blockKey],
        ['INCR', hitKey],
        ['PTTL', hitKey],
      ]);

      const blockPttl = typeof blockPttlRaw === 'number' ? blockPttlRaw : -2;
      const totalHits = typeof totalHitsRaw === 'number' ? totalHitsRaw : 1;
      let pttl = typeof pttlRaw === 'number' ? pttlRaw : -1;

      if (totalHits === 1 || pttl < 0) {
        await sendRedisPipeline(this.redisEndpoint, [['PEXPIRE', hitKey, ttl]]);
        pttl = ttl;
      }

      let isBlocked = blockPttl > 0;
      let timeToBlockExpire = isBlocked ? Math.ceil(blockPttl / 1000) : 0;

      if (totalHits > limit && blockDuration > 0 && !isBlocked) {
        await sendRedisPipeline(this.redisEndpoint, [['SET', blockKey, '1', 'PX', blockDuration]]);
        isBlocked = true;
        timeToBlockExpire = Math.ceil(blockDuration / 1000);
      }

      this.lastFallbackReason = null;

      return {
        totalHits,
        timeToExpire: Math.max(1, Math.ceil(pttl / 1000)),
        isBlocked,
        timeToBlockExpire,
      };
    } catch (err) {
      this.lastFallbackReason = (err as Error).message;
      const now = Date.now();
      if (now - this.lastWarnAt > 30_000) {
        this.lastWarnAt = now;
        this.logger.warn(
          `Redis throttler unavailable (${this.lastFallbackReason}); falling back to in-memory storage.`,
        );
      }
      return this.memoryFallback.increment(key, ttl, limit, blockDuration, throttlerName);
    }
  }
}
