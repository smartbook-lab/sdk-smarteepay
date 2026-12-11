import { SmartbookError, secureUrl, validateMode, integer } from './common.js';
const transient = new Set([408, 429, 500, 502, 503, 504]);
const MAX_RESPONSE = 262144;
async function readJson(response) {
  const type = response.headers.get('content-type') || '';
  if (!/application\/(?:[a-z0-9.+-]+\+)?json/i.test(type))
    throw new SmartbookError('API returned a non-JSON response', {
      code: 'INVALID_RESPONSE',
      status: response.status,
    });
  let text = '';
  if (response.body?.getReader) {
    const reader = response.body.getReader(),
      decoder = new TextDecoder();
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_RESPONSE) {
          await reader.cancel();
          throw new SmartbookError('API response exceeds size limit', {
            code: 'INVALID_RESPONSE',
            status: response.status,
          });
        }
        text += decoder.decode(value, { stream: true });
      }
      text += decoder.decode();
    } finally {
      reader.releaseLock();
    }
  } else {
    text = await response.text();
    if (new TextEncoder().encode(text).length > MAX_RESPONSE)
      throw new SmartbookError('API response exceeds size limit', {
        code: 'INVALID_RESPONSE',
        status: response.status,
      });
  }
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw Error('Expected object');
    return value;
  } catch {
    throw new SmartbookError('API returned invalid JSON', {
      code: 'INVALID_RESPONSE',
      status: response.status,
    });
  }
}
export class ServerTransport {
  #authorization;
  constructor({
    baseUrl,
    appId,
    secret,
    mode = 'sandbox',
    allowInsecureLocalhost = false,
    timeoutMs = 10000,
    maxRetries = 2,
    retryDelayMs = 200,
    fetch: fetcher = globalThis.fetch,
  }) {
    if (typeof window !== 'undefined' && typeof window.document !== 'undefined')
      throw new SmartbookError(
        'Secret-bearing SDK clients must run on a server',
        { code: 'SERVER_ONLY' }
      );
    validateMode(mode, appId);
    if (
      typeof secret !== 'string' ||
      !new RegExp(`^sb_${mode}_secret_[A-Za-z0-9_-]{32,80}$`).test(secret)
    )
      throw new SmartbookError('A matching server app secret is required', {
        code: 'INVALID_CONFIGURATION',
      });
    this.baseUrl = secureUrl(baseUrl, { mode, allowInsecureLocalhost }).origin;
    this.appId = appId;
    this.mode = mode;
    this.timeoutMs = integer(timeoutMs, 'timeoutMs', 1, 120000);
    this.maxRetries = integer(maxRetries, 'maxRetries', 0, 5);
    this.retryDelayMs = integer(retryDelayMs, 'retryDelayMs', 0, 2000);
    if (typeof fetcher !== 'function')
      throw new SmartbookError('A Fetch-compatible transport is required', {
        code: 'INVALID_CONFIGURATION',
      });
    this.fetch = fetcher;
    this.#authorization = `Basic ${Buffer.from(`${appId}:${secret}`).toString(
      'base64'
    )}`;
    Object.freeze(this);
  }
  [Symbol.for('nodejs.util.inspect.custom')]() {
    return { appId: this.appId, mode: this.mode, baseUrl: this.baseUrl };
  }
  async request(
    path,
    {
      method = 'GET',
      body,
      idempotencyKey,
      accessToken,
      signal,
      retry = true,
    } = {}
  ) {
    const retries = retry ? this.maxRetries : 0;
    for (let attempt = 0; ; attempt++) {
      if (signal?.aborted)
        throw new SmartbookError('Request cancelled', { code: 'ABORTED' });
      const controller = new AbortController(),
        abort = () => controller.abort();
      signal?.addEventListener('abort', abort, { once: true });
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      let response, error;
      try {
        response = await this.fetch(new URL(path, this.baseUrl).href, {
          method,
          redirect: 'error',
          credentials: 'omit',
          cache: 'no-store',
          signal: controller.signal,
          headers: {
            Accept: 'application/json',
            ...(body === undefined
              ? {}
              : { 'Content-Type': 'application/json' }),
            Authorization: accessToken
              ? `Bearer ${accessToken}`
              : this.#authorization,
            ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        const data = await readJson(response);
        if (!response.ok)
          throw new SmartbookError(
            typeof data.error === 'string'
              ? data.error
              : 'Smartbook request failed',
            {
              code: typeof data.code === 'string' ? data.code : 'API_ERROR',
              status: response.status,
              retryable: transient.has(response.status),
              requestId: response.headers.get('x-request-id') || undefined,
            }
          );
        if (data.mode && data.mode !== this.mode)
          throw new SmartbookError('Response integration mode mismatch', {
            code: 'MODE_MISMATCH',
            status: response.status,
          });
        return data;
      } catch (cause) {
        error =
          cause instanceof SmartbookError
            ? cause
            : new SmartbookError(
                signal?.aborted
                  ? 'Request cancelled'
                  : controller.signal.aborted
                  ? 'Smartbook request timed out'
                  : 'Unable to reach Smartbook',
                {
                  code: signal?.aborted
                    ? 'ABORTED'
                    : controller.signal.aborted
                    ? 'TIMEOUT'
                    : 'NETWORK_ERROR',
                  retryable: !signal?.aborted,
                }
              );
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
      }
      if (!error.retryable || attempt >= retries || signal?.aborted)
        throw error;
      const header = response?.headers.get('retry-after');
      const retryAfter =
        header && /^\d+$/.test(header)
          ? Number(header) * 1000
          : header
          ? Math.max(0, Date.parse(header) - Date.now()) || 0
          : 0;
      if (retryAfter > 2000) {
        error.retryAfterMs = retryAfter;
        throw error;
      }
      const delay = Math.max(
        retryAfter,
        Math.min(
          2000,
          this.retryDelayMs * 2 ** attempt + Math.random() * this.retryDelayMs
        )
      );
      if (delay)
        await new Promise((resolve, reject) => {
          const abortDelay = () => {
            clearTimeout(wait);
            signal?.removeEventListener('abort', abortDelay);
            reject(
              new SmartbookError('Request cancelled', { code: 'ABORTED' })
            );
          };
          const wait = setTimeout(() => {
            signal?.removeEventListener('abort', abortDelay);
            resolve();
          }, delay);
          signal?.addEventListener('abort', abortDelay, { once: true });
          if (signal?.aborted) abortDelay();
        });
    }
  }
}
