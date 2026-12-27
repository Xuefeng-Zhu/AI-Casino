import { expect, it } from 'vitest';
import { hostedPolicy, labOrigin } from '../operator/hostedPolicy';

it('keeps browser-only builds self-contained', () => {
  expect(labOrigin()).toBe('');
  expect(hostedPolicy('')).toContain("connect-src 'self';");
});

it('allows the exact Lab origin over HTTPS and WSS only and leaves the other directives alone', () => {
  const origin = 'https://sample-lab-123.convex.cloud';
  const extra = ' ' + origin + ' wss://sample-lab-123.convex.cloud';
  const result = hostedPolicy(origin);
  expect(result).toBe(hostedPolicy().replace("connect-src 'self'", "connect-src 'self'" + extra));
});

it.each([
  'http://sample-lab-123.convex.cloud', 'https://*.convex.cloud',
  'https://example.convex.cloud.evil.test', 'https://example.convex.site',
  'https://guest@example.convex.cloud', 'https://example.convex.cloud:443',
  'https://example.convex.cloud/path', 'https://example.convex.cloud?debug',
  "https://example.convex.cloud; script-src *", 'https://example.convex.cloud\n',
  'http://127.0.0.1:3210',
])('rejects an invalid hosted Lab target %j', (value) => {
  expect(() => hostedPolicy(value)).toThrow('CASINO_CONVEX_URL');
});
