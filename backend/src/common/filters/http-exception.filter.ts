import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';
import { RequestWithId } from '../middleware/request-id.middleware';

interface NormalizedErrorPayload {
  code: string;
  message: string;
}

/**
 * Formats all HTTP and unhandled exceptions into `{ error: { code, message }, requestId }`.
 */
@Catch()
export class GlobalHttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalHttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<RequestWithId>();
    const requestId = request.requestId ?? 'unknown';

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let errorBody: NormalizedErrorPayload = {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred.',
    };

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse = exception.getResponse();

      if (typeof exceptionResponse === 'string') {
        errorBody = {
          code: this.defaultCodeForStatus(status),
          message: exceptionResponse,
        };
      } else if (typeof exceptionResponse === 'object' && exceptionResponse !== null) {
        const resObj = exceptionResponse as Record<string, unknown>;
        const rawMessage = resObj.message;
        const message = Array.isArray(rawMessage)
          ? rawMessage.join('; ')
          : typeof rawMessage === 'string'
            ? rawMessage
            : exception.message;

        const code =
          typeof resObj.code === 'string'
            ? resObj.code
            : typeof resObj.error === 'string'
              ? resObj.error.toUpperCase().replace(/\s+/g, '_')
              : this.defaultCodeForStatus(status);

        errorBody = { code, message };
      }
    } else if (exception instanceof Error) {
      const parserErr = exception as Error & { type?: string; status?: number; statusCode?: number };
      const errStatus = parserErr.status ?? parserErr.statusCode;

      if (parserErr.type === 'entity.too.large' || errStatus === HttpStatus.PAYLOAD_TOO_LARGE) {
        status = HttpStatus.PAYLOAD_TOO_LARGE;
        errorBody = {
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Request payload exceeds the maximum allowed size (16KB).',
        };
      } else if (parserErr.type === 'entity.parse.failed' || errStatus === HttpStatus.BAD_REQUEST) {
        status = HttpStatus.BAD_REQUEST;
        errorBody = {
          code: 'INVALID_JSON',
          message: 'Malformed JSON in request body.',
        };
      } else {
        this.logger.error(`Unhandled error [${requestId}]: ${exception.message}`, exception.stack);
      }
    } else {
      this.logger.error(`Unhandled non-Error exception [${requestId}]`);
    }

    response.status(status).json({
      error: errorBody,
      requestId,
    });
  }

  private defaultCodeForStatus(status: number): string {
    switch (status) {
      case HttpStatus.BAD_REQUEST:
        return 'BAD_REQUEST';
      case HttpStatus.UNAUTHORIZED:
        return 'UNAUTHORIZED';
      case HttpStatus.FORBIDDEN:
        return 'FORBIDDEN';
      case HttpStatus.NOT_FOUND:
        return 'NOT_FOUND';
      case HttpStatus.CONFLICT:
        return 'CONFLICT';
      case HttpStatus.PAYLOAD_TOO_LARGE:
        return 'PAYLOAD_TOO_LARGE';
      case HttpStatus.TOO_MANY_REQUESTS:
        return 'RATE_LIMIT_EXCEEDED';
      case HttpStatus.SERVICE_UNAVAILABLE:
        return 'SERVICE_UNAVAILABLE';
      default:
        return 'INTERNAL_SERVER_ERROR';
    }
  }
}
