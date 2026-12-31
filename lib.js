// Torch core. Pure functions: no network, no page. Tested in test/lib.test.mjs.

export const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
export const PUMP = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';
export const LAUNCHLAB = 'LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj';
export const METADATA = 'metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s';
export const ATA_PROGRAM = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
export const INCINERATOR = '1nc1nerator11111111111111111111111111111111';

/* ---------- base58 ---------- */
const ALPHA = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function decode58(s) {
  let n = 0n;
  for (const c of s) {
    const i = ALPHA.indexOf(c);
    if (i < 0) throw new Error('not base58');
    n = n * 58n + BigInt(i);
  }
  const out = [];
  while (n) { out.unshift(Number(n & 255n)); n >>= 8n; }
  for (const c of s) { if (c !== '1') break; out.unshift(0); }
  return Uint8Array.from(out);
}
export function encode58(bytes) {
  let n = 0n, s = '';
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  while (n) { s = ALPHA[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b) break; s = '1' + s; }
  return s;
}

/* ---------- reading what people paste (addresses, signatures or links) ---------- */
function pick(text, length) {
  for (const m of String(text).match(/[1-9A-HJ-NP-Za-km-z]{32,90}/g) || []) {
    if (decode58(m).length === length) return m;
  }
  return null;
}
export const findAddress = (text) => pick(text, 32);
export const findSignature = (text) => pick(text, 64);

/* ---------- program derived addresses ---------- */
const P = 2n ** 255n - 19n;
const mod = (a) => ((a % P) + P) % P;
function pow(b, e) { let r = 1n; b = mod(b); while (e) { if (e & 1n) r = (r * b) % P; b = (b * b) % P; e >>= 1n; } return r; }
const D = mod(-121665n * pow(121666n, P - 2n));
function onCurve(bytes) {
  let y = 0n;
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? bytes[i] & 127 : bytes[i]);
  if (y >= P) return false;
  const y2 = (y * y) % P;
  const x2 = mod((y2 - 1n) * pow(D * y2 + 1n, P - 2n));
  return x2 === 0n || pow(x2, (P - 1n) / 2n) === 1n;
}
export async function derive(seeds, program) {
  const text = new TextEncoder(), parts = seeds.map((s) => (typeof s === 'string' ? text.encode(s) : s));
  for (let bump = 255; bump >= 0; bump--) {
    const all = [...parts, Uint8Array.of(bump), decode58(program), text.encode('ProgramDerivedAddress')];
    const buf = new Uint8Array(all.reduce((n, a) => n + a.length, 0));
    let at = 0;
    for (const a of all) { buf.set(a, at); at += a.length; }
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
    if (!onCurve(hash)) return encode58(hash);
  }
  throw new Error('no address found');
}
export const curveAddress = (mint) => derive(['bonding-curve', decode58(mint)], PUMP);
// Raydium LaunchLab pools are filed under the coin and what it was sold for: SOL or USD1.
export const LAUNCHLAB_QUOTES = ['So11111111111111111111111111111111111111112', 'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEkuB'];
export const launchLabAddress = (mint, quote) => derive(['pool', decode58(mint), decode58(quote)], LAUNCHLAB);
export const metadataAddress = (mint) => derive(['metadata', decode58(METADATA), decode58(mint)], METADATA);

// The dead wallet's standard account for one coin.
export const deadAccount = (mint, program) => derive([decode58(INCINERATOR), decode58(program), decode58(mint)], ATA_PROGRAM);
export function readBalance(account) {
  if (!account) return 0n;
  const i = account.data?.parsed?.info;
  if (![TOKEN, TOKEN_2022].includes(account.owner) || !i?.tokenAmount) throw new Error('not a token account');
  return BigInt(i.tokenAmount.amount);
}

/* ---------- account readers ---------- */
const bytesOf = (account) => Uint8Array.from(atob(account.data[0]), (c) => c.charCodeAt(0));

export function readMint(account) {
  const parsed = account?.data?.parsed;
  if (!parsed || parsed.type !== 'mint' || ![TOKEN, TOKEN_2022].includes(account.owner)) return null;
  const i = parsed.info, ext = Object.fromEntries((i.extensions || []).map((e) => [e.extension, e.state || {}]));
  return {
    program: account.owner, supply: BigInt(i.supply), decimals: i.decimals,
    mintAuthority: i.mintAuthority || null, freezeAuthority: i.freezeAuthority || null,
    delegate: ext.permanentDelegate?.delegate || null,
    name: ext.tokenMetadata?.name || '', symbol: ext.tokenMetadata?.symbol || '',
  };
}
// pump.fun writes each coin's starting supply into its bonding curve account.
export function readCurve(account) {
  if (!account || account.owner !== PUMP) return null;
  const b = bytesOf(account);
  if (b.length < 49) return null;
  const v = new DataView(b.buffer);
  return { start: v.getBigUint64(40, true), complete: b[48] === 1, mayhem: b.length > 81 && b[81] === 1 };
}
// Raydium LaunchLab writes it into the launch pool. The pool must name this coin, or it is ignored.
export function readLaunchLab(account, mint) {
  if (!account || account.owner !== LAUNCHLAB) return null;
  const b = bytesOf(account);
  if (b.length < 237 || encode58(b.subarray(205, 237)) !== mint) return null;
  return { start: new DataView(b.buffer).getBigUint64(21, true), raydium: true, mayhem: false };
}
export function readMetadata(account) {
  if (!account || account.owner !== METADATA) return null;
  const b = bytesOf(account), v = new DataView(b.buffer), t = new TextDecoder();
  let at = 65;
  const str = () => {
    const n = v.getUint32(at, true);
    if (at + 4 + n > b.length) throw new Error('bad metadata');
    const s = t.decode(b.subarray(at + 4, at + 4 + n)).replace(/\0/g, '').trim();
    at += 4 + n;
    return s;
  };
  try { return { name: str(), symbol: str() }; } catch { return null; }
}

/* ---------- burn transactions ---------- */
export function readTransaction(tx) {
  if (tx.meta?.err) return { failed: true, time: tx.blockTime, burns: [], moves: [] };
  const keys = tx.transaction.message.accountKeys.map((k) => k.pubkey || k);
  const holders = {}, decimals = {};
  for (const b of [...(tx.meta.preTokenBalances || []), ...(tx.meta.postTokenBalances || [])]) {
    holders[keys[b.accountIndex]] = { owner: b.owner, mint: b.mint };
    decimals[b.mint] = b.uiTokenAmount.decimals;
  }
  const all = [...tx.transaction.message.instructions, ...(tx.meta.innerInstructions || []).flatMap((x) => x.instructions)];
  const burns = [], moves = [];
  for (const ix of all) {
    if (![TOKEN, TOKEN_2022].includes(ix.programId) || !ix.parsed) continue;
    const { type, info } = ix.parsed;
    const amount = BigInt(info.tokenAmount?.amount ?? info.amount ?? 0);
    if (!amount) continue;
    if (type === 'burn' || type === 'burnChecked') {
      burns.push({ mint: info.mint, amount, decimals: info.tokenAmount?.decimals ?? decimals[info.mint] ?? null,
        by: holders[info.account]?.owner || info.authority || info.multisigAuthority });
    } else if (type.startsWith('transfer')) {
      const to = holders[info.destination], from = holders[info.source], mint = info.mint || to?.mint || from?.mint;
      if (mint) moves.push({ mint, amount, decimals: info.tokenAmount?.decimals ?? decimals[mint] ?? null,
        from: from?.owner || info.authority, to: to?.owner || info.destination });
    }
  }
  return { failed: false, time: tx.blockTime, burns, moves };
}

/* ---------- verdicts ---------- */
export function judgeCoin(mint, curve, deadBalance = 0n) {
  const known = !!curve && curve.start > 0n && !curve.mayhem;
  const burned = known && curve.start > mint.supply ? curve.start - mint.supply : 0n;
  return {
    known, burned, start: known ? curve.start : null, dead: deadBalance,
    grew: known && mint.supply > curve.start,
    share: known ? Number((burned * 1000000n) / curve.start) / 10000 : null,
  };
}
export function judgeTransaction(t, mint) {
  if (t.failed) return { kind: 'failed' };
  const sum = (list) => list.reduce((n, x) => n + x.amount, 0n);
  const mine = t.burns.filter((b) => !mint || b.mint === mint);
  if (mine.length) {
    const same = mine.filter((b) => b.mint === mine[0].mint);
    return { kind: 'burned', mint: mine[0].mint, amount: sum(same), decimals: mine[0].decimals, by: mine[0].by, count: same.length };
  }
  if (t.burns.length) return { kind: 'other-coin', mint: t.burns[0].mint, amount: t.burns[0].amount, decimals: t.burns[0].decimals };
  const moved = t.moves.filter((m) => !mint || m.mint === mint);
  const dead = moved.filter((m) => m.to === INCINERATOR);
  if (dead.length) return { kind: 'dead-wallet', mint: dead[0].mint, amount: sum(dead.filter((m) => m.mint === dead[0].mint)), decimals: dead[0].decimals, by: dead[0].from };
  if (moved.length) return { kind: 'moved', mint: moved[0].mint, amount: moved[0].amount, decimals: moved[0].decimals, by: moved[0].from, to: moved[0].to, count: moved.length };
  return { kind: 'none' };
}

/* ---------- words and numbers ---------- */
export function amountText(raw, decimals) {
  if (decimals == null) return raw.toString() + ' raw units';
  const base = 10n ** BigInt(decimals), whole = raw / base, part = raw % base;
  if (whole >= 1000n || !part) return whole.toLocaleString('en-US');
  const f = part.toString().padStart(decimals, '0').slice(0, 4).replace(/0+$/, '');
  return whole.toLocaleString('en-US') + (f ? '.' + f : whole ? '' : ' (less than 0.0001)');
}
export function shareText(share, burned) {
  if (!burned) return '0%';
  if (share < 0.01) return 'Under 0.01%';
  return (share >= 99.995 && share < 100 ? 99.99 : +share.toFixed(2)) + '%';
}
export const short = (a) => a.slice(0, 4) + '…' + a.slice(-4);
