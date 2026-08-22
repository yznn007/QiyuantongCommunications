export type ErrorCode =
  | 'AUTH_NOT_CONFIGURED'
  | 'AUTH_FORBIDDEN'
  | 'VALIDATION_FAILED'
  | 'NOT_FOUND'
  | 'BARCODE_CONFLICT'
  | 'STOCK_INSUFFICIENT'
  | 'STATE_CONFLICT'
  | 'INTERNAL_ERROR';

export class DomainError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'DomainError';
  }
}
