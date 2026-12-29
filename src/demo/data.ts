export type ItemKind = 'code' | 'doc' | 'diff' | 'log' | 'sql' | 'pdf';

export interface WorkspaceItem {
  id: string;
  title: string;
  folder: string;
  kind: ItemKind;
}

export const ITEMS: WorkspaceItem[] = [
  { id: 'proration', title: 'proration.ts', folder: 'src/billing', kind: 'code' },
  { id: 'spec-pdf', title: 'invoice-spec.pdf', folder: 'docs', kind: 'pdf' },
  { id: 'release', title: 'release-notes.md', folder: 'docs', kind: 'doc' },
  { id: 'diff', title: 'invoice.diff', folder: 'src/billing', kind: 'diff' },
  { id: 'server', title: 'dev-server.log', folder: 'logs', kind: 'log' },
  { id: 'migration', title: '004_seats.sql', folder: 'db/migrations', kind: 'sql' },
];

export const CODE_LINES: Array<{ n: number; tokens: Array<[string, string?]> }> = [
  { n: 1, tokens: [['export interface ', 'kw'], ['PlanChange ', 'ty'], ['{']] },
  { n: 2, tokens: [['  previousCents', 'id'], [': '], ['number', 'ty'], [';']] },
  { n: 3, tokens: [['  nextCents', 'id'], [': '], ['number', 'ty'], [';']] },
  { n: 4, tokens: [['  start', 'id'], [': '], ['number', 'ty'], [';']] },
  { n: 5, tokens: [['  end', 'id'], [': '], ['number', 'ty'], [';']] },
  { n: 6, tokens: [['  at', 'id'], [': '], ['number', 'ty'], [';']] },
  { n: 7, tokens: [['}']] },
  { n: 8, tokens: [['']] },
  { n: 9, tokens: [['export function ', 'kw'], ['prorate', 'fn'], ['(c: ', ''], ['PlanChange', 'ty'], ['): ', ''], ['number', 'ty'], [' {']] },
  { n: 10, tokens: [['  const ', 'kw'], ['span = ', ''], ['Math', 'ty'], ['.max(', ''], ['1', 'num'], [', c.end - c.start);']] },
  { n: 11, tokens: [['  const ', 'kw'], ['left = ', ''], ['Math', 'ty'], ['.max(', ''], ['0', 'num'], [', c.end - c.at);']] },
  { n: 12, tokens: [['  const ', 'kw'], ['ratio = ', ''], ['Math', 'ty'], ['.min(', ''], ['1', 'num'], [', left / span);']] },
  { n: 13, tokens: [['  const ', 'kw'], ['delta = c.nextCents - c.previousCents;']] },
  { n: 14, tokens: [['']] },
  { n: 15, tokens: [['  // Half-even on charges, ceil on credits', 'cm']] },
  { n: 16, tokens: [['  const ', 'kw'], ['raw = delta * ratio;']] },
  { n: 17, tokens: [['  return ', 'kw'], ['raw < ', ''], ['0', 'num'], [' ? ', ''], ['Math', 'ty'], ['.ceil(raw) : ', ''], ['Math', 'ty'], ['.round(raw);']] },
  { n: 18, tokens: [['}']] },
  { n: 19, tokens: [['']] },
  { n: 20, tokens: [['export function ', 'kw'], ['preview', 'fn'], ['(seats: ', ''], ['number', 'ty'], [', unit: ', ''], ['number', 'ty'], [') {']] },
  { n: 21, tokens: [['  const ', 'kw'], ['sub = seats * unit;']] },
  { n: 22, tokens: [['  const ', 'kw'], ['tax = ', ''], ['Math', 'ty'], ['.round(sub * ', ''], ['0.0825', 'num'], [');']] },
  { n: 23, tokens: [['  return ', 'kw'], ['{ sub, tax, total: sub + tax };']] },
  { n: 24, tokens: [['}']] },
];

export const DIFF_LINES: Array<{ oldN: string; newN: string; sign: ' ' | '+' | '-'; text: string }> = [
  { oldN: '41', newN: '41', sign: ' ', text: 'export function calcTax(sub: number, bps: number) {' },
  { oldN: '42', newN: '42', sign: ' ', text: '  if (sub <= 0 || bps <= 0) return 0;' },
  { oldN: '43', newN: '', sign: '-', text: '  return Math.floor((sub * bps) / 10_000);' },
  { oldN: '', newN: '43', sign: '+', text: '  const scaled = sub * bps;' },
  { oldN: '', newN: '44', sign: '+', text: '  const whole = Math.floor(scaled / 10_000);' },
  { oldN: '', newN: '45', sign: '+', text: '  const rem = scaled % 10_000;' },
  { oldN: '', newN: '46', sign: '+', text: '  if (rem > 5_000) return whole + 1;' },
  { oldN: '', newN: '47', sign: '+', text: '  if (rem === 5_000) return whole + (whole & 1);' },
  { oldN: '', newN: '48', sign: '+', text: '  return whole;' },
  { oldN: '44', newN: '49', sign: ' ', text: '}' },
  { oldN: '45', newN: '50', sign: ' ', text: '' },
  { oldN: '46', newN: '51', sign: ' ', text: 'export function fmtCents(cents: number) {' },
  { oldN: '47', newN: '', sign: '-', text: '  return `$${(cents / 100).toFixed(2)}`;' },
  { oldN: '', newN: '52', sign: '+', text: '  return new Intl.NumberFormat("en-US", {' },
  { oldN: '', newN: '53', sign: '+', text: '    style: "currency", currency: "USD",' },
  { oldN: '', newN: '54', sign: '+', text: '  }).format(cents / 100);' },
  { oldN: '48', newN: '55', sign: ' ', text: '}' },
];

export const LOG_LINES: Array<{ time: string; level: 'ok' | 'dim' | 'warn'; msg: string }> = [
  { time: '14:02:11', level: 'dim', msg: 'vite v6.2.0 ready in 148 ms' },
  { time: '14:02:11', level: 'dim', msg: 'listening on http://127.0.0.1:4100' },
  { time: '14:02:14', level: 'ok', msg: 'POST /v1/invoices/preview  200  11 ms' },
  { time: '14:02:16', level: 'ok', msg: 'POST /v1/subscriptions/prorate  200  18 ms' },
  { time: '14:02:19', level: 'warn', msg: 'retry webhook evt_9f2a1c (attempt 2/5, 429)' },
  { time: '14:02:21', level: 'ok', msg: 'webhook evt_9f2a1c delivered  200  64 ms' },
  { time: '14:02:24', level: 'ok', msg: 'GET  /v1/seats?org=org_48k2  200  7 ms' },
  { time: '14:02:28', level: 'dim', msg: 'vitest: 28 passed (28) in 112 ms' },
  { time: '14:02:31', level: 'ok', msg: 'POST /v1/invoices/finalize  200  23 ms' },
  { time: '14:02:35', level: 'ok', msg: 'GET  /v1/invoices/in_3091  200  6 ms' },
];

export const EXTRA_ITEMS: WorkspaceItem[] = [
  { id: 'webhook', title: 'webhook-payload.json', folder: 'fixtures', kind: 'code' },
];

export const ALL_ITEMS: WorkspaceItem[] = [...ITEMS, ...EXTRA_ITEMS];

export const WEBHOOK_LINES: Array<{ n: number; text: string; kind?: 'kw' | 'cm' }> = [
  { n: 1, text: '{' },
  { n: 2, text: '  "id": "evt_9f2a1c084e",' },
  { n: 3, text: '  "type": "invoice.finalized",' },
  { n: 4, text: '  "created": 1732024934,' },
  { n: 5, text: '  "data": {' },
  { n: 6, text: '    "invoice_id": "in_3091",' },
  { n: 7, text: '    "organization": "org_48k2",' },
  { n: 8, text: '    "subtotal_cents": 24000,' },
  { n: 9, text: '    "tax_cents": 1980,' },
  { n: 10, text: '    "total_cents": 25980,' },
  { n: 11, text: '    "rounding": "half_even"' },
  { n: 12, text: '  }' },
  { n: 13, text: '}' },
];

export const SQL_LINES: Array<{ n: number; text: string; kind?: 'kw' | 'cm' }> = [
  { n: 1, text: '-- Enforce per-organization seat cap on active members', kind: 'cm' },
  { n: 2, text: 'ALTER TABLE organizations', kind: 'kw' },
  { n: 3, text: '  ADD COLUMN seat_limit INTEGER NOT NULL DEFAULT 5;' },
  { n: 4, text: '' },
  { n: 5, text: 'ALTER TABLE organizations', kind: 'kw' },
  { n: 6, text: '  ADD CONSTRAINT organizations_seat_limit_positive' },
  { n: 7, text: '  CHECK (seat_limit >= 1 AND seat_limit <= 5000);' },
  { n: 8, text: '' },
  { n: 9, text: 'CREATE UNIQUE INDEX CONCURRENTLY idx_members_active_email', kind: 'kw' },
  { n: 10, text: '  ON org_members (org_id, lower(email))' },
  { n: 11, text: '  WHERE revoked_at IS NULL;' },
  { n: 12, text: '' },
  { n: 13, text: 'CREATE INDEX CONCURRENTLY idx_invoices_org_created', kind: 'kw' },
  { n: 14, text: '  ON invoices (org_id, created_at DESC);' },
];
