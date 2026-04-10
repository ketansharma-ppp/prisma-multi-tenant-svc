import * as Sentry from '@sentry/node';
import { AppError, InternalServerError } from '../exception-handling/app.exception.js';
import { logger } from '../shared/logger.js';

import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';

// Type definitions for database errors
interface DatabaseError extends Error {
  code: string;
  meta?: unknown;
}

// Type guard for database errors
function isDatabaseError(error: Error): error is DatabaseError {
  return 'code' in error && 'meta' in error;
}

interface ErrorResponse {
  statusCode: number;
  message: string;
  code?: string;
  details?: unknown;
}

// Error Response Handlers - organized by error type
const ErrorHandlers = {
  prisma(error: DatabaseError): ErrorResponse {
    const errorMap: Record<string, ErrorResponse> = {
      P2002: {
        statusCode: 409,
        message: 'A record with this value already exists.',
      },
      P2025: {
        statusCode: 404,
        message: 'Record not found.',
      },
      P2003: {
        statusCode: 400,
        message: 'Foreign key constraint failed.',
      },
      P2014: {
        statusCode: 400,
        message: 'The change you are trying to make would violate the required relation.',
      },
      P2000: {
        statusCode: 400,
        message: 'The provided value is too long for the field.',
      },
      P2001: {
        statusCode: 404,
        message: 'The requested record does not exist.',
      },
      P2004: {
        statusCode: 400,
        message: 'A constraint failed on the database.',
      },
      P2011: {
        statusCode: 400,
        message: 'Null value provided for required field.',
      },
      P2012: {
        statusCode: 400,
        message: 'Missing a required value.',
      },
      P2021: {
        statusCode: 500,
        message: 'The requested table does not exist in the database.',
      },
      P2022: {
        statusCode: 500,
        message: 'The requested column does not exist in the database.',
      },
      P2024: {
        statusCode: 500,
        message: 'Database connection timeout.',
      },
      P2034: {
        statusCode: 409,
        message: 'Transaction failed due to a write conflict or deadlock.',
      },
      P2033: {
        statusCode: 500,
        message: 'Database operation failed.',
      },
    };

    const errorResponse = errorMap[error.code] ?? {
      statusCode: 500,
      message: 'Database operation failed.',
    };

    return {
      ...errorResponse,
      code: error.code,
      details: error.meta,
    };
  },

  validation(error: FastifyError): ErrorResponse {
    const validation = error.validation;
    if (validation !== undefined && validation.length > 0) {
      return {
        statusCode: 400,
        message: validation.map((err) => err.message).join(', '),
        code: 'VALIDATION_ERROR',
        details: validation,
      };
    }
    return {
      statusCode: 400,
      message: error.message,
      code: 'VALIDATION_ERROR',
    };
  },
};

// Error Context and Logging Utilities
const ErrorUtils = {
  createContext(request: FastifyRequest): {
    url: string;
    method: string;
    params: unknown;
    query: unknown;
    headers: Record<string, unknown>;
    body: unknown;
    userAgent: string;
    ip: string;
    timestamp: string;
  } {
    return {
      url: request.url,
      method: request.method,
      params: request.params,
      query: request.query,
      headers: {
        ...request.headers,
        authorization: undefined, // Remove sensitive data
      },
      body: request.body,
      userAgent: request.headers['user-agent'] ?? 'unknown',
      ip: request.ip,
      timestamp: new Date().toISOString(),
    };
  },

  log(error: unknown, request: FastifyRequest): void {
    const errorContext = this.createContext(request);

    if (error instanceof Error && isDatabaseError(error)) {
      logger.warn(
        `⚠️ Database error: ${JSON.stringify({
          code: error.code,
          name: error.name,
          message: error.message,
          meta: error.meta,
          context: errorContext,
        })}`,
      );
    } else if (error instanceof AppError) {
      logger.warn(
        `⚠️ Application error: ${JSON.stringify({
          name: error.name,
          message: error.message,
          statusCode: error.statusCode.toString(),
          context: errorContext,
        })}`,
      );
    } else if (error instanceof Error && 'statusCode' in error && error.statusCode === 429) {
      logger.warn(
        `⚠️ Rate limit error: ${JSON.stringify({
          name: error.name,
          message: error.message,
          statusCode: error.statusCode.toString(),
          context: errorContext,
        })}`,
      );
    } else if (error instanceof Error) {
      logger.warn(
        `⚠️ Unhandled error: ${JSON.stringify({
          name: error.name,
          message: error.message,
          stack: error.stack ?? 'undefined',
          context: errorContext,
        })}`,
      );
    } else {
      logger.error(
        `❌ Unknown error: ${JSON.stringify({
          error: String(error),
          context: errorContext,
        })}`,
      );
    }
  },
};

// Sentry Integration Utilities
const SentryUtils = {
  capture(error: unknown, request: FastifyRequest): void {
    try {
      // Skip known handled errors (ValidationError, AuthenticationError, ShiftAccessError, RateLimitError, FST_ERR_VALIDATION)
      if (
        typeof error === 'object' &&
        error !== null &&
        (('name' in error &&
          (error.name === 'ValidationError' ||
            error.name === 'AuthenticationError' ||
            error.name === 'ShiftAccessError' ||
            error.name === 'RateLimitError')) ||
          ('code' in error && error.code === 'FST_ERR_VALIDATION'))
      ) {
        const errorMessage = 'message' in error && typeof error.message === 'string' ? error.message : 'Validation error';
        logger.info(`Skipping sentry capture for error: ${errorMessage}`);
        return;
      }

      Sentry.withScope((scope) => {
        // Add request context (excluding sensitive data)
        scope.setContext('request', {
          method: request.method,
          url: request.url,
          headers: request.headers,
          query: request.query,
          params: request.params,
        });

        // Add tags for better error grouping and filtering
        scope.setTag('error_type', error instanceof Error ? error.name : 'Unknown');
        scope.setTag('http_method', request.method);
        scope.setTag('route', request.url.split('?')[0]);

        // Set fingerprint for better error grouping
        if (error instanceof Error) {
          scope.setFingerprint(['{{ default }}', error.name, request.method, request.url.split('?')[0] ?? '']);
        }

        Sentry.captureException(error);
      });

      logger.debug('Error captured in Sentry');
    } catch (sentryError) {
      logger.error(`❌ Failed to capture error in Sentry: ${String(sentryError)}`);
    }
  },
};

export function errorHandler(error: unknown, request: FastifyRequest, reply: FastifyReply): FastifyReply {
  let errorResponse: ErrorResponse;

  // Log error with context
  ErrorUtils.log(error, request);

  // Handle different types of errors
  if (error instanceof Error && isDatabaseError(error)) {
    errorResponse = ErrorHandlers.prisma(error);
  } else if (error instanceof AppError) {
    errorResponse = {
      statusCode: error.statusCode,
      message: error.message,
      code: error.name,
    };
  } else if (typeof error === 'object' && error !== null && 'validation' in error) {
    errorResponse = ErrorHandlers.validation(error as FastifyError);
  } else if (error instanceof Error && 'statusCode' in error && error.statusCode === 429) {
    errorResponse = {
      statusCode: 429,
      message: 'Too many requests. Please try in some time.',
      code: 'RateLimitError',
    };
  } else {
    const internalError = new InternalServerError('An unexpected error occurred. Please try again later.');
    errorResponse = {
      statusCode: internalError.statusCode,
      message: internalError.message,
      code: internalError.name,
    };
  }

  // Capture error in Sentry
  SentryUtils.capture(error, request);

  return reply.status(errorResponse.statusCode).send({
    status: false,
    message: errorResponse.message,
    error: {
      code: errorResponse.code,
      details: errorResponse.details,
    },
  });
}
