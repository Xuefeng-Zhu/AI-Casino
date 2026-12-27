// The hosted Lab may only dial its own Convex Cloud deployment. Never
// interpolate unvalidated config into a response header or an esbuild define.
export function labOrigin(value = ''): string {
  if (!value) return '';
  if (!/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.convex\.cloud$/.test(value)) {
    throw new Error('CASINO_CONVEX_URL must be an exact HTTPS Convex Cloud origin');
  }
  return value;
}

export function hostedPolicy(value?: string): string {
  const lab = labOrigin(value);
  const connections = lab ? `'self' ${lab} wss://${new URL(lab).host}` : "'self'";
  return [
    "default-src 'self'",
    "script-src 'self'",
    'connect-src ' + connections,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'none'",
  ].join('; ');
}
