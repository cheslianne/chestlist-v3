import type { NextFunction, Request, Response } from 'express';

export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.status).json({
      data: null,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  const message =
    err instanceof Error && err.message === 'Origin not allowed by CORS policy.'
      ? 'Request origin is not permitted.'
      : 'Something went wrong on our end. Please try again.';

  const status =
    err instanceof Error && err.message === 'Origin not allowed by CORS policy.' ? 403 : 500;

  // Never log raw secrets, PINs, or diary prose
  console.error('[Chestlist][ServerError]', {
    status,
    name: err instanceof Error ? err.name : 'UnknownError',
  });

  res.status(status).json({
    data: null,
    error: {
      code: status === 403 ? 'CORS_FORBIDDEN' : 'INTERNAL_ERROR',
      message,
    },
  });
}
