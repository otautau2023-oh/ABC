import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const app = express();

app.use(express.json({ limit: '512kb' }));

// ---------- Security helpers ----------
function sanitizeText(value: unknown, maxLen = 200): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim().slice(0, maxLen);
}

function isPositiveAmount(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 50000;
}

function isAllowedBridgeUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

// ---------- ESC/POS Generator (80mm / 58mm thermal compatible) ----------
interface DocketPayload {
  headerTitle?: string;
  station?: string;
  paperWidth?: '58mm' | '80mm';
  orderRef?: string;
  tableName?: string;
  buzzerNumber?: string;
  staffName?: string;
  timeOfOrder?: string;
  items?: Array<{
    qty: number;
    name: string;
    seat?: string;
    modifications?: string[];
    allergyNote?: string;
  }>;
  footerNote?: string;
  copies?: number;
}

function buildEscPosBytes(docket: DocketPayload): Buffer {
  const width = docket.paperWidth === '58mm' ? 32 : 48;
  const divider = '-'.repeat(width) + '\n';
  const eqDivider = '='.repeat(width) + '\n';

  const chunks: Buffer[] = [];
  const pushText = (text: string) => chunks.push(Buffer.from(text, 'ascii'));
  const pushCmd = (...bytes: number[]) => chunks.push(Buffer.from(bytes));

  const sanitizeAscii = (s: string) =>
    sanitizeText(s, 240).replace(/[^\x20-\x7E]/g, '-');

  // ESC @ Initialize
  pushCmd(0x1b, 0x40);
  // Center align + double size header
  pushCmd(0x1b, 0x61, 0x01);
  pushCmd(0x1b, 0x45, 0x01);
  pushCmd(0x1d, 0x21, 0x11);
  pushText(`${sanitizeAscii(docket.headerTitle || 'OTAUTAU HOTEL')}\n`);
  pushCmd(0x1d, 0x21, 0x00);
  pushText(`${sanitizeAscii((docket.station || 'KITCHEN').toUpperCase())} DOCKET\n`);
  pushCmd(0x1b, 0x45, 0x00);
  pushText(eqDivider);

  // Left align metadata
  pushCmd(0x1b, 0x61, 0x00);
  if (docket.tableName || docket.buzzerNumber) {
    pushCmd(0x1b, 0x45, 0x01);
    pushCmd(0x1d, 0x21, 0x01);
    const line = [
      docket.tableName ? `TBL: ${sanitizeAscii(docket.tableName)}` : '',
      docket.buzzerNumber ? `BUZZER: #${sanitizeAscii(docket.buzzerNumber)}` : '',
    ]
      .filter(Boolean)
      .join('  ');
    pushText(`${line}\n`);
    pushCmd(0x1d, 0x21, 0x00);
    pushCmd(0x1b, 0x45, 0x00);
  }
  if (docket.orderRef) pushText(`ORDER: ${sanitizeAscii(docket.orderRef)}\n`);
  if (docket.staffName) pushText(`STAFF: ${sanitizeAscii(docket.staffName)}\n`);
  if (docket.timeOfOrder) pushText(`TIME:  ${sanitizeAscii(docket.timeOfOrder)}\n`);
  pushText(divider);

  const items = Array.isArray(docket.items) ? docket.items.slice(0, 100) : [];
  for (const item of items) {
    const qty = Math.max(1, Math.min(999, Math.floor(Number(item.qty) || 1)));
    const seatTag = item.seat ? `[${sanitizeAscii(item.seat)}] ` : '';
    pushCmd(0x1b, 0x45, 0x01);
    pushText(`${qty}x ${seatTag}${sanitizeAscii(item.name)}\n`);
    pushCmd(0x1b, 0x45, 0x00);
    if (Array.isArray(item.modifications)) {
      for (const mod of item.modifications.slice(0, 20)) {
        pushText(`   > ${sanitizeAscii(mod)}\n`);
      }
    }
    if (item.allergyNote) {
      pushCmd(0x1b, 0x45, 0x01);
      pushText(`   ** ALLERGY: ${sanitizeAscii(item.allergyNote)} **\n`);
      pushCmd(0x1b, 0x45, 0x00);
    }
  }

  pushText(divider);
  if (docket.footerNote) {
    pushCmd(0x1b, 0x61, 0x01);
    pushText(`${sanitizeAscii(docket.footerNote)}\n`);
  }
  pushText('\n\n\n');
  // Partial cut GS V 66 3
  pushCmd(0x1d, 0x56, 0x42, 0x03);

  return Buffer.concat(chunks);
}

// ---------- App-Start Access Lock Auth (Server-Side Only) ----------
const ACCESS_SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const ACCESS_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 8;

let claimedAccess: { usernameHash: string; passwordHash: string } | null = null;
const revokedAccessTokenIds = new Set<string>();
const failedLoginBuckets = new Map<string, { count: number; resetAt: number }>();

function hashAccessField(value: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(value, salt, 32).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyAccessField(value: string, storedHash: string): boolean {
  if (!storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, hashHex] = parts;
  const candidate = crypto.scryptSync(value, salt, 32);
  const expected = Buffer.from(hashHex, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

function timingSafeCompareStrings(aRaw: string, bRaw: string): boolean {
  const a = crypto.scryptSync(aRaw, 'otautau-access-env-salt', 32);
  const b = crypto.scryptSync(bRaw, 'otautau-access-env-salt', 32);
  return crypto.timingSafeEqual(a, b);
}

function normalizeUsername(raw: string): string {
  return sanitizeText(raw, 64).toLowerCase();
}

function getClientKey(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  const firstFwd = typeof fwd === 'string' ? fwd.split(',')[0].trim() : '';
  return firstFwd || req.socket.remoteAddress || 'unknown';
}

function isLoginRateLimited(key: string): boolean {
  const entry = failedLoginBuckets.get(key);
  if (!entry) return false;
  if (Date.now() > entry.resetAt) {
    failedLoginBuckets.delete(key);
    return false;
  }
  return entry.count >= MAX_LOGIN_ATTEMPTS;
}

function recordFailedLogin(key: string): void {
  const now = Date.now();
  const entry = failedLoginBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    failedLoginBuckets.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return;
  }
  entry.count += 1;
}

function clearFailedLogin(key: string): void {
  failedLoginBuckets.delete(key);
}

function signAccessToken(usernameDisplay: string): string {
  const jti = crypto.randomBytes(16).toString('hex');
  const payload = Buffer.from(
    JSON.stringify({
      scope: 'app-access',
      jti,
      sub: sanitizeText(usernameDisplay, 40),
      exp: Date.now() + ACCESS_TOKEN_TTL_MS,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', ACCESS_SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAccessToken(token: string): { valid: boolean; jti?: string; username?: string } {
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false };
  const [payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', ACCESS_SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  const a = Buffer.from(sigB64);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { valid: false };
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      scope?: string;
      jti?: string;
      sub?: string;
      exp?: number;
    };
    if (
      parsed.scope !== 'app-access' ||
      typeof parsed.jti !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now() ||
      revokedAccessTokenIds.has(parsed.jti)
    ) {
      return { valid: false };
    }
    return { valid: true, jti: parsed.jti, username: parsed.sub || 'Staff' };
  } catch {
    return { valid: false };
  }
}

function extractBearerToken(req: Request): string {
  const authHeader = req.headers.authorization || '';
  return authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
}

function requireAppAccess(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const result = token ? verifyAccessToken(token) : { valid: false };
  if (!result.valid) {
    res.setHeader('X-App-Locked', '1');
    res.status(401).json({ error: 'App is locked. Sign in to continue.' });
    return;
  }
  next();
}

// ---------- API Routes ----------
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, timezone: 'Pacific/Auckland' });
});

// App Access Lock routes (public entrypoints)
app.get('/api/access/status', (_req: Request, res: Response) => {
  const envConfigured = Boolean(
    process.env.APP_ACCESS_USERNAME?.trim() && process.env.APP_ACCESS_PASSWORD?.trim()
  );
  res.json({
    envConfigured,
    claimed: envConfigured || Boolean(claimedAccess),
  });
});

app.post('/api/access/claim', (req: Request, res: Response) => {
  const envUser = process.env.APP_ACCESS_USERNAME?.trim();
  const envPass = process.env.APP_ACCESS_PASSWORD?.trim();
  if (envUser && envPass) {
    res.status(409).json({ error: 'Access credentials are already configured via server secrets.' });
    return;
  }
  if (claimedAccess) {
    res.status(409).json({ error: 'Access login has already been claimed. Please sign in.' });
    return;
  }

  const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const rawPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(rawUsername)) {
    res.status(400).json({ error: 'Username must be 3 to 32 letters, numbers, dots, or dashes.' });
    return;
  }
  if (rawPassword.length < 4 || rawPassword.length > 64) {
    res.status(400).json({ error: 'Password must be 4 to 64 characters.' });
    return;
  }

  claimedAccess = {
    usernameHash: hashAccessField(normalizeUsername(rawUsername)),
    passwordHash: hashAccessField(rawPassword),
  };

  res.json({
    unlocked: true,
    username: sanitizeText(rawUsername, 32),
    token: signAccessToken(rawUsername),
    message: 'Access login saved for this server session. Set APP_ACCESS_USERNAME and APP_ACCESS_PASSWORD in Secrets before deploying.',
  });
});

app.post('/api/access/login', (req: Request, res: Response) => {
  const clientKey = getClientKey(req);
  if (isLoginRateLimited(clientKey)) {
    res.status(429).json({ error: 'Too many failed attempts. Please wait a few minutes and try again.' });
    return;
  }

  const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const rawPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
  if (!rawUsername || !rawPassword || rawUsername.length > 64 || rawPassword.length > 64) {
    res.status(400).json({ error: 'Enter both username and password.' });
    return;
  }

  const envUser = process.env.APP_ACCESS_USERNAME?.trim();
  const envPass = process.env.APP_ACCESS_PASSWORD?.trim();
  const normalizedUser = normalizeUsername(rawUsername);

  let matched = false;
  if (envUser && envPass) {
    const userOk = timingSafeCompareStrings(normalizedUser, normalizeUsername(envUser));
    const passOk = timingSafeCompareStrings(rawPassword, envPass);
    matched = userOk && passOk;
  } else if (claimedAccess) {
    const userOk = verifyAccessField(normalizedUser, claimedAccess.usernameHash);
    const passOk = verifyAccessField(rawPassword, claimedAccess.passwordHash);
    matched = userOk && passOk;
  } else {
    res.status(428).json({ error: 'No access login configured yet. Set up access first.' });
    return;
  }

  if (!matched) {
    recordFailedLogin(clientKey);
    res.status(401).json({ error: 'Invalid username or password.' });
    return;
  }

  clearFailedLogin(clientKey);
  res.json({
    unlocked: true,
    username: sanitizeText(rawUsername, 32),
    token: signAccessToken(rawUsername),
  });
});

app.get('/api/access/verify', (req: Request, res: Response) => {
  const token = extractBearerToken(req);
  const result = token ? verifyAccessToken(token) : { valid: false };
  if (!result.valid) {
    res.setHeader('X-App-Locked', '1');
    res.status(401).json({ valid: false });
    return;
  }
  res.json({ valid: true, username: result.username });
});

app.post('/api/access/logout', (req: Request, res: Response) => {
  const token = extractBearerToken(req);
  if (token) {
    const result = verifyAccessToken(token);
    if (result.jti) {
      revokedAccessTokenIds.add(result.jti);
    }
  }
  res.json({ ok: true });
});

// Protect operational API routes behind verified app access token
app.use('/api/eftpos', requireAppAccess);
app.use('/api/printers', requireAppAccess);
app.use('/api/staff', requireAppAccess);
app.use('/api/editor', requireAppAccess);

// EFTPOS NZ Terminal Status (never returns secrets)
app.get('/api/eftpos/status', (_req: Request, res: Response) => {
  const liveConfigured = Boolean(
    process.env.EFTPOS_NZ_ENDPOINT &&
      process.env.EFTPOS_NZ_API_KEY &&
      process.env.EFTPOS_NZ_TERMINAL_ID
  );
  res.json({
    mode: liveConfigured ? 'live' : 'simulator',
    provider: sanitizeText(process.env.EFTPOS_NZ_PROVIDER || 'Worldline / Paymark EFTPOS NZ', 80),
    merchantIdMasked: process.env.EFTPOS_NZ_MERCHANT_ID
      ? `****${process.env.EFTPOS_NZ_MERCHANT_ID.slice(-4)}`
      : 'DEMO-NZ-0001',
    terminalId: sanitizeText(process.env.EFTPOS_NZ_TERMINAL_ID || 'OH-POS-01', 40),
    printBridgeConfigured: Boolean(process.env.PRINT_BRIDGE_URL),
    note: liveConfigured
      ? 'Connected to live EFTPOS NZ terminal gateway.'
      : 'Running in compliant test simulator mode. Add EFTPOS_NZ_* credentials in Secrets to process live NZ cards.',
  });
});

// EFTPOS NZ Transaction Bridge
app.post('/api/eftpos/transaction', async (req: Request, res: Response) => {
  const {
    type,
    amount,
    surcharge = 0,
    cashOut = 0,
    reference,
    cardHint,
  } = req.body ?? {};

  const allowedTypes = new Set(['purchase', 'preauth', 'capture', 'void', 'refund', 'settlement']);
  if (typeof type !== 'string' || !allowedTypes.has(type)) {
    res.status(400).json({ error: 'Invalid EFTPOS NZ transaction type.' });
    return;
  }

  if (type !== 'settlement' && !isPositiveAmount(amount)) {
    res.status(400).json({ error: 'Amount must be between $0.01 and $50,000.00 NZD.' });
    return;
  }

  const safeSurcharge =
    typeof surcharge === 'number' && Number.isFinite(surcharge) && surcharge >= 0 && surcharge <= 5000
      ? surcharge
      : 0;
  const safeCashOut =
    typeof cashOut === 'number' && Number.isFinite(cashOut) && cashOut >= 0 && cashOut <= 1000
      ? cashOut
      : 0;
  const safeRef = sanitizeText(reference || `OH-${Date.now().toString().slice(-6)}`, 60);

  const liveEndpoint = process.env.EFTPOS_NZ_ENDPOINT;
  const liveKey = process.env.EFTPOS_NZ_API_KEY;

  if (liveEndpoint && liveKey && isAllowedBridgeUrl(liveEndpoint)) {
    try {
      const upstream = await fetch(liveEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${liveKey}`,
        },
        body: JSON.stringify({
          merchantId: process.env.EFTPOS_NZ_MERCHANT_ID,
          terminalId: process.env.EFTPOS_NZ_TERMINAL_ID,
          type,
          amountCents: type === 'settlement' ? 0 : Math.round(amount * 100),
          surchargeCents: Math.round(safeSurcharge * 100),
          cashOutCents: Math.round(safeCashOut * 100),
          reference: safeRef,
        }),
      });
      const payload = await upstream.json();
      if (!upstream.ok) {
        res.status(502).json({ error: 'EFTPOS NZ gateway declined request.', details: payload });
        return;
      }
      res.json({ mode: 'live', approved: true, reference: safeRef, ...payload });
      return;
    } catch {
      res.status(502).json({ error: 'Unable to reach live EFTPOS NZ terminal gateway.' });
      return;
    }
  }

  // Compliant simulator response matching Worldline/Paymark NZ response schema
  const authCode = crypto.randomInt(100000, 999999).toString();
  const rrn = `NZ${Date.now().toString().slice(-10)}`;
  const chosenCard =
    cardHint === 'visa'
      ? 'Visa Debit / Credit'
      : cardHint === 'mastercard'
        ? 'Mastercard'
        : 'EFTPOS Cheque / Savings';

  res.json({
    mode: 'simulator',
    approved: true,
    responseCode: '00',
    responseText: type === 'settlement' ? 'SETTLEMENT OK' : 'ACCEPTED',
    transactionType: type,
    reference: safeRef,
    authCode,
    rrn,
    cardType: type === 'settlement' ? 'N/A' : chosenCard,
    terminalId: sanitizeText(process.env.EFTPOS_NZ_TERMINAL_ID || 'OH-POS-01', 40),
    amountTotal: type === 'settlement' ? 0 : Number((amount + safeSurcharge + safeCashOut).toFixed(2)),
    surcharge: safeSurcharge,
    cashOut: safeCashOut,
    timestampNz: new Intl.DateTimeFormat('en-NZ', {
      timeZone: 'Pacific/Auckland',
      dateStyle: 'short',
      timeStyle: 'medium',
    }).format(new Date()),
    receiptLines: [
      'OTAUTAU HOTEL',
      'MAIN ST, OTAUTAU, SOUTHLAND NZ',
      `TERM: ${sanitizeText(process.env.EFTPOS_NZ_TERMINAL_ID || 'OH-POS-01', 40)}`,
      `TYPE: ${type.toUpperCase()}`,
      type !== 'settlement' ? `CARD: ${chosenCard}` : 'BATCH CUTOVER COMPLETE',
      `REF:  ${safeRef}`,
      `AUTH: ${authCode}  RRN: ${rrn}`,
      type !== 'settlement' ? `TOTAL: NZD $${(amount + safeSurcharge + safeCashOut).toFixed(2)}` : '',
      'SIMULATOR MODE - NOT CHARGED',
    ].filter(Boolean),
  });
});

// Thermal Printer ESC/POS builder & optional local bridge dispatch
app.post('/api/printers/escpos', async (req: Request, res: Response) => {
  const docket = (req.body?.docket ?? {}) as DocketPayload;
  const buffer = buildEscPosBytes(docket);
  const escposBase64 = buffer.toString('base64');

  const bridgeUrl = process.env.PRINT_BRIDGE_URL;
  if (bridgeUrl && isAllowedBridgeUrl(bridgeUrl)) {
    try {
      const bridgeRes = await fetch(bridgeUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(process.env.PRINT_BRIDGE_TOKEN
            ? { Authorization: `Bearer ${process.env.PRINT_BRIDGE_TOKEN}` }
            : {}),
        },
        body: JSON.stringify({
          station: sanitizeText(docket.station || 'kitchen', 30),
          paperWidth: docket.paperWidth === '58mm' ? '58mm' : '80mm',
          copies: Math.max(1, Math.min(5, Number(docket.copies) || 1)),
          escposBase64,
        }),
      });
      if (bridgeRes.ok) {
        res.json({
          dispatched: true,
          mode: 'bridge',
          byteLength: buffer.length,
          escposBase64,
        });
        return;
      }
    } catch {
      // Fall back gracefully to browser/download print
    }
  }

  res.json({
    dispatched: false,
    mode: 'browser',
    byteLength: buffer.length,
    escposBase64,
    message: 'ESC/POS payload ready. Printed via browser thermal dialog or download for local bridge.',
  });
});

// Server-side scrypt PIN hashing for POS quick-switch staff codes
app.post('/api/staff/hash-pin', (req: Request, res: Response) => {
  const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
  if (!/^\d{4,6}$/.test(pin)) {
    res.status(400).json({ error: 'PIN must be 4 to 6 digits.' });
    return;
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 32).toString('hex');
  res.json({ pinCodeHash: `scrypt$${salt}$${derived}` });
});

app.post('/api/staff/verify-pin', (req: Request, res: Response) => {
  const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
  const stored = typeof req.body?.pinCodeHash === 'string' ? req.body.pinCodeHash : '';
  if (!/^\d{4,6}$/.test(pin) || !stored.startsWith('scrypt$')) {
    res.json({ valid: false });
    return;
  }
  const parts = stored.split('$');
  if (parts.length !== 3) {
    res.json({ valid: false });
    return;
  }
  const [, salt, hashHex] = parts;
  const candidate = crypto.scryptSync(pin, salt, 32);
  const expected = Buffer.from(hashHex, 'hex');
  const valid =
    candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
  res.json({ valid });
});

// ---------- Menu & Photo Editor Passcode Auth (Server-Side Only) ----------
const EDITOR_SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const EDITOR_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
let claimedEditorPasscodeHash: string | null = null;

function hashSecret(value: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(value, salt, 32).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifySecret(value: string, storedHash: string): boolean {
  if (!storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, hashHex] = parts;
  const candidate = crypto.scryptSync(value, salt, 32);
  const expected = Buffer.from(hashHex, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

function signEditorToken(): string {
  const payload = Buffer.from(
    JSON.stringify({ scope: 'menu-editor', exp: Date.now() + EDITOR_TOKEN_TTL_MS })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', EDITOR_SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyEditorToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', EDITOR_SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  const a = Buffer.from(sigB64);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      scope?: string;
      exp?: number;
    };
    return parsed.scope === 'menu-editor' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

app.get('/api/editor/status', (_req: Request, res: Response) => {
  const envConfigured = Boolean(process.env.MENU_EDITOR_PASSCODE?.trim());
  res.json({
    envConfigured,
    claimed: envConfigured || Boolean(claimedEditorPasscodeHash),
  });
});

app.post('/api/editor/claim', (req: Request, res: Response) => {
  const envPasscode = process.env.MENU_EDITOR_PASSCODE?.trim();
  if (envPasscode) {
    res.status(409).json({ error: 'Editor passcode is already configured via server secrets.' });
    return;
  }
  if (claimedEditorPasscodeHash) {
    res.status(409).json({ error: 'Editor passcode has already been claimed. Enter it to unlock.' });
    return;
  }
  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
  if (!/^[a-zA-Z0-9]{4,16}$/.test(passcode)) {
    res.status(400).json({ error: 'Passcode must be 4 to 16 letters or digits.' });
    return;
  }
  claimedEditorPasscodeHash = hashSecret(passcode);
  res.json({
    unlocked: true,
    token: signEditorToken(),
    message: 'Passcode claimed for this server session. Set MENU_EDITOR_PASSCODE in Secrets before deploying.',
  });
});

app.post('/api/editor/unlock', (req: Request, res: Response) => {
  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
  if (!passcode || passcode.length > 32) {
    res.status(400).json({ error: 'Enter a valid passcode.' });
    return;
  }

  const envPasscode = process.env.MENU_EDITOR_PASSCODE?.trim();
  let matched = false;
  if (envPasscode) {
    const a = crypto.scryptSync(passcode, 'otautau-env-salt', 32);
    const b = crypto.scryptSync(envPasscode, 'otautau-env-salt', 32);
    matched = crypto.timingSafeEqual(a, b);
  } else if (claimedEditorPasscodeHash) {
    matched = verifySecret(passcode, claimedEditorPasscodeHash);
  } else {
    res.status(428).json({ error: 'No passcode set yet. Claim your editor passcode first.' });
    return;
  }

  if (!matched) {
    res.status(401).json({ error: 'Incorrect passcode. Please try again.' });
    return;
  }

  res.json({ unlocked: true, token: signEditorToken() });
});

app.get('/api/editor/verify', (req: Request, res: Response) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token || !verifyEditorToken(token)) {
    res.status(401).json({ valid: false });
    return;
  }
  res.json({ valid: true });
});

// ---------- Vite Dev / Static Production Serving ----------
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: process.env.DISABLE_HMR !== 'true' },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Otautau Hotel server running on http://localhost:${PORT}`);
  });
}

startServer();
