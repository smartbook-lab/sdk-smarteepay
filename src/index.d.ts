export type IntegrationMode = 'sandbox' | 'live';
export interface ServerOptions {
  baseUrl: string;
  appId: string;
  secret: string;
  mode?: IntegrationMode;
  allowInsecureLocalhost?: boolean;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  fetch?: typeof globalThis.fetch;
}
export class SmartbookError extends Error {
  code: string;
  status: number;
  retryable: boolean;
  requestId?: string;
  retryAfterMs?: number;
  toJSON(): Record<string, unknown>;
}
export interface Payment {
  payment_id: string;
  app_id: string;
  mode: IntegrationMode;
  amount: number;
  /** Applied rate for this payment in basis points; not a fixed pricing promise. */
  fee_bps: number;
  fee_minor: number;
  recipient_minor: number;
  currency: string;
  status:
    | 'pending'
    | 'processing'
    | 'succeeded'
    | 'failed'
    | 'cancelled'
    | 'expired';
  mock: boolean;
  expires_at: string;
  created_at: string;
  qr_data_url?: string;
  app_url?: string;
  display_code?: string;
}
export class SmarteePay {
  constructor(options: ServerOptions);
  readonly mode: IntegrationMode;
  readonly appId: string;
  createPayment(
    input: { amount: number; currency: 'LKR' | 'USD' | 'JPY' },
    options: { idempotencyKey: string; signal?: AbortSignal }
  ): Promise<Payment>;
  getBalance(options?: {
    currency?: 'LKR' | 'USD' | 'JPY';
    signal?: AbortSignal;
  }): Promise<WalletBalance>;
  getTransactions(options?: {
    source?: 'all' | 'smarteepay';
    limit?: number;
    cursor?: string;
    signal?: AbortSignal;
  }): Promise<WalletTransactions>;
  getPayment(
    paymentId: string,
    options?: { signal?: AbortSignal }
  ): Promise<Payment>;
}

export interface WalletBalance {
  mode: IntegrationMode;
  mock: boolean;
  wallet_id: string;
  currency: string;
  status: string | number;
  is_frozen: boolean;
  balances_minor: {
    available: number;
    pending: number;
    pending_withdrawal: number;
  };
}
export interface WalletTransaction {
  transaction_id: string;
  type: string;
  status: string;
  amount_minor: number;
  currency: string;
  description: string;
  reference: string | null;
  app_id: string | null;
  source: 'smarteepay' | 'wallet';
  created_at: string;
}
export interface WalletTransactions {
  mode: IntegrationMode;
  mock: boolean;
  source: 'all' | 'smarteepay';
  wallet_id: string;
  transactions: WalletTransaction[];
  next_cursor: string | null;
}
