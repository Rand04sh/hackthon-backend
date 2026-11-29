import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { MulterError } from 'multer';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Internal server error';

    if (exception instanceof MulterError) {
      status =
        exception.code === 'LIMIT_FILE_SIZE'
          ? HttpStatus.PAYLOAD_TOO_LARGE
          : HttpStatus.BAD_REQUEST;
      message =
        exception.code === 'LIMIT_FILE_SIZE'
          ? 'File too large'
          : 'Invalid file upload';
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if (typeof body === 'object' && body !== null) {
        const res = body as { message?: string | string[] };
        message = res.message ?? message;
      }
    } else {
      const error =
        exception instanceof Error ? exception : new Error(String(exception));

      if (this.isDuplicateKey(error)) {
        status = HttpStatus.CONFLICT;
        message = 'Resource already exists';
      } else if (error.name === 'CastError') {
        status = HttpStatus.BAD_REQUEST;
        message = 'Invalid request parameter';
      } else if (error.name === 'ValidationError') {
        status = HttpStatus.BAD_REQUEST;
        message = 'Validation failed';
      } else {
        this.logger.error(
          `${request.method} ${request.url} -> ${error.message}`,
          error.stack,
        );
      }
    }

    response.status(status).json({
      statusCode: status,
      timestamp: new Date().toISOString(),
      path: request.url,
      message,
    });
  }

  private isDuplicateKey(error: Error): boolean {
    return (
      'code' in error &&
      (error as { code?: number }).code === 11000
    );
  }
}
