export type ErrorCode =
  | 'AUTH_NOT_CONFIGURED'
  | 'AUTH_FORBIDDEN'
  | 'AUTH_PENDING_INVITE'
  | 'VALIDATION_FAILED'
  | 'NOT_FOUND'
  | 'BARCODE_CONFLICT'
  | 'IDENTITY_CONFLICT'
  | 'STOCK_INSUFFICIENT'
  | 'STATE_CONFLICT'
  | 'TRACKING_RULE_VIOLATION'
  | 'ARCHIVE_CONFLICT'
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
