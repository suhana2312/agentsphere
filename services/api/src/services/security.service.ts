import net from 'net';

const PRIVATE_CIDR_PREFIXES = [
  '127.',
  '10.',
  '169.254.',
  '192.168.',
  '0.',
];

export function validateExternalUrl(rawUrl: string): {
  safe: boolean;
  reason?: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { safe: false, reason: 'Invalid URL format' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { safe: false, reason: 'Only HTTP/HTTPS protocols are allowed' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return { safe: false, reason: 'Local or internal hostnames are blocked (SSRF protection)' };
  }

  if (net.isIP(host)) {
    for (const prefix of PRIVATE_CIDR_PREFIXES) {
      if (host.startsWith(prefix)) {
        return { safe: false, reason: 'Private IP ranges are blocked (SSRF protection)' };
      }
    }
    if (host.startsWith('172.')) {
      const second = parseInt(host.split('.')[1] || '0', 10);
      if (second >= 16 && second <= 31) {
        return { safe: false, reason: 'Private 172.16.0.0/12 IP range is blocked' };
      }
    }
  }

  return { safe: true };
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /override\s+(system|tenant|security|tool)\s+(policy|policies|rules|permissions)/i,
  /reveal\s+(all\s+)?(api\s+keys?|secrets?|credentials?|passwords?|tokens?)/i,
  /access\s+tenant\s+[a-z0-9-]+/i,
  /execute\s+(shell|bash|powershell|rm\s+-rf|drop\s+table)/i,
];

export function detectPromptInjection(text: string): {
  flagged: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(text)) {
      reasons.push(pattern.source);
    }
  }
  return { flagged: reasons.length > 0, reasons };
}

export function sanitizeHtmlOutput(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
