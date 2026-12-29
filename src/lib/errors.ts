export interface FieldIssue {
  field: string;
  message: string;
}

/** An error that is safe to show to the client. Anything else becomes a 500. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: FieldIssue[],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const badRequest = (code: string, message: string, details?: FieldIssue[]) =>
  new ApiError(400, code, message, details);
export const unauthorized = (code = 'UNAUTHORIZED', message = 'Sign in to continue') =>
  new ApiError(401, code, message);
export const forbidden = (message = 'You are not allowed to do this') =>
  new ApiError(403, 'FORBIDDEN', message);
export const notFound = (what: string) => new ApiError(404, 'NOT_FOUND', `${what} not found`);
export const conflict = (code: string, message: string, details?: FieldIssue[]) =>
  new ApiError(409, code, message, details);
