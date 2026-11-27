import {
  ArgumentsHost,
  Catch,
  ConflictException,
  ExceptionFilter,
  HttpException,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';

/**
 * Turns Prisma errors that are really client errors into proper HTTP statuses instead of 500.
 * Typical case: two requests pass a "does it exist?" check at the same time and the second insert
 * hits the unique constraint.
 */
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(PrismaExceptionFilter.name);

  catch(error: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    const exception = this.toHttpException(error);
    const response = host.switchToHttp().getResponse<Response>();
    response.status(exception.getStatus()).json(exception.getResponse());
  }

  private toHttpException(error: Prisma.PrismaClientKnownRequestError): HttpException {
    switch (error.code) {
      case 'P2002': {
        // e.g. { modelName: 'Network', target: ['slug'] }
        const target = (error.meta?.target as string[] | string | undefined) ?? [];
        const fields = Array.isArray(target) ? target.join(', ') : target;
        return new ConflictException(
          fields ? `A record with this ${fields} already exists` : 'Record already exists',
        );
      }
      case 'P2025':
        return new NotFoundException('Record not found');
      case 'P2003':
        return new BadRequestException('Related record does not exist or is still referenced');
      default:
        this.logger.error(`Unhandled Prisma error ${error.code}: ${error.message}`);
        return new InternalServerErrorException();
    }
  }
}
