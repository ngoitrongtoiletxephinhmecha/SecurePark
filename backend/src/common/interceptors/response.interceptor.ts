import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, map } from 'rxjs';

export interface ApiSuccessEnvelope<T> {
  data: T;
  meta?: Record<string, unknown>;
}

/**
 * Wraps controller return values in the standard `{ data, meta? }` envelope.
 * If a controller explicitly returns `{ data, meta }`, it is preserved without double-wrapping.
 */
@Injectable()
export class ResponseEnvelopeInterceptor<T> implements NestInterceptor<T, ApiSuccessEnvelope<T>> {
  intercept(_context: ExecutionContext, next: CallHandler<T>): Observable<ApiSuccessEnvelope<T>> {
    return next.handle().pipe(
      map((payload) => {
        if (
          payload !== null &&
          typeof payload === 'object' &&
          'data' in (payload as Record<string, unknown>) &&
          Object.keys(payload as Record<string, unknown>).every(
            (key) => key === 'data' || key === 'meta',
          )
        ) {
          return payload as unknown as ApiSuccessEnvelope<T>;
        }

        return { data: payload };
      }),
    );
  }
}
