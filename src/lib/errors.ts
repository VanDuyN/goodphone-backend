export interface FieldIssue {
  field: string;
  message: string;
}

/** Every error code, by HTTP status. `docs/API.md` has the same table, and a test compares them. */
export const ERROR_CODES = {
  400: [
    'VALIDATION_ERROR',
    'INVALID_JSON',
    'INVALID_BODY',
    'INVALID_UPLOAD',
    'INVALID_URL',
    'INVALID_RESET_CODE',
    'INVALID_EMAIL_CODE',
  ],
  401: ['UNAUTHORIZED', 'TOKEN_EXPIRED', 'INVALID_CREDENTIALS', 'INVALID_REFRESH_TOKEN'],
  403: ['FORBIDDEN', 'NOT_PURCHASED', 'ACCOUNT_BLOCKED'],
  404: ['NOT_FOUND', 'ROUTE_NOT_FOUND'],
  409: [
    'EMAIL_TAKEN',
    'INSUFFICIENT_STOCK',
    'QUANTITY_LIMIT',
    'PRODUCT_UNAVAILABLE',
    'CART_ITEM_MISSING',
    'TOTAL_CHANGED',
    'STOCK_CHANGED',
    'IN_STOCK',
    'TOO_MANY_PHOTOS',
    'INVALID_STATUS_CHANGE',
    'RETURN_NOT_POSSIBLE',
    'IDEMPOTENCY_KEY_REUSED',
    'ORDERS_IN_PROGRESS',
    'EXPORT_TOO_LARGE',
    'DISCOUNT_NOT_VALID',
    'DISCOUNT_BELOW_MINIMUM',
    'DISCOUNT_EXISTS',
  ],
  413: ['FILE_TOO_LARGE', 'BODY_TOO_LARGE'],
  429: ['TOO_MANY_REQUESTS'],
  500: ['INTERNAL_ERROR'],
  503: ['NOT_READY', 'MAIL_UNAVAILABLE'],
} as const;

type ErrorStatus = keyof typeof ERROR_CODES;
export type ErrorCode = (typeof ERROR_CODES)[ErrorStatus][number];
type CodeOf<Status extends ErrorStatus> = (typeof ERROR_CODES)[Status][number];

/** An error that is safe to show to the client. Anything else becomes a 500. */
export class ApiError<Status extends ErrorStatus = ErrorStatus> extends Error {
  constructor(
    readonly status: Status,
    readonly code: CodeOf<Status>,
    message: string,
    readonly details?: FieldIssue[],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const badRequest = (code: CodeOf<400>, message: string, details?: FieldIssue[]) =>
  new ApiError(400, code, message, details);
export const unauthorized = (code: CodeOf<401> = 'UNAUTHORIZED', message = 'Sign in to continue') =>
  new ApiError(401, code, message);
export const forbidden = (message = 'You are not allowed to do this') =>
  new ApiError(403, 'FORBIDDEN', message);
export const notFound = (what: string) => new ApiError(404, 'NOT_FOUND', `${what} not found`);
export const conflict = (code: CodeOf<409>, message: string, details?: FieldIssue[]) =>
  new ApiError(409, code, message, details);
