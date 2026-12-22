const REDACT_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'apikey',
  'api_key',
  'encrypted_api_key',
  'token',
  'refreshtoken',
  'refresh_token',
  'accesstoken',
  'access_token',
  'secret',
  'authorization',
  'x-api-key',
  'x-service-token',
]);

export function redactSensitive(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (value.startsWith('sk-') || value.startsWith('ag_')) {
      return `${value.slice(0, 5)}••••[REDACTED]`;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(redactSensitive);
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (REDACT_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSensitive(v);
      }
    }
    return out;
  }
  return value;
}

export function logInfo(message: string, meta: Record<string, unknown> = {}): void {
  console.log(
    JSON.stringify({
      level: 'info',
      ts: new Date().toISOString(),
      message,
      ...(redactSensitive(meta) as Record<string, unknown>),
    })
  );
}

export function logError(message: string, meta: Record<string, unknown> = {}): void {
  console.error(
    JSON.stringify({
      level: 'error',
      ts: new Date().toISOString(),
      message,
      ...(redactSensitive(meta) as Record<string, unknown>),
    })
  );
}
