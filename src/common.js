export class SmartbookError extends Error {
  constructor(
    message,
    {
      code = 'REQUEST_FAILED',
      status = 0,
      retryable = false,
      requestId,
      retryAfterMs,
    } = {}
  ) {
    super(message);
    this.name = 'SmartbookError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
    this.requestId = requestId;
    this.retryAfterMs = retryAfterMs;
  }
  toJSON() {
    return {
      name: this.name,
      message: this.message,
      code: this.code,
      status: this.status,
      retryable: this.retryable,
      requestId: this.requestId,
      retryAfterMs: this.retryAfterMs,
    };
  }
}
export function validateMode(mode, appId) {
  if (
    !['sandbox', 'live'].includes(mode) ||
    typeof appId !== 'string' ||
    !new RegExp(`^sb_${mode}_[A-Za-z0-9_-]{16,80}$`).test(appId)
  )
    throw new SmartbookError(
      'App ID does not match the selected integration mode',
      { code: 'INVALID_CONFIGURATION' }
    );
}
export function secureUrl(
  value,
  { mode, allowInsecureLocalhost = false, redirect = false } = {}
) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new SmartbookError('A valid absolute URL is required', {
      code: 'INVALID_CONFIGURATION',
    });
  }
  const local =
    allowInsecureLocalhost &&
    mode === 'sandbox' &&
    url.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.hash ||
    (url.protocol !== 'https:' && !local) ||
    (!redirect && (url.pathname !== '/' || url.search))
  )
    throw new SmartbookError(
      'Use HTTPS URLs without credentials; explicit sandbox localhost HTTP is available for local testing',
      { code: 'INVALID_CONFIGURATION' }
    );
  return url;
}
export function integer(value, name, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max)
    throw new SmartbookError(`Invalid ${name}`, {
      code: 'INVALID_CONFIGURATION',
    });
  return value;
}
