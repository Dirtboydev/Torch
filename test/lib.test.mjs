import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../lib.js';

const COIN = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', OTHER = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const DEV = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU', FRIEND = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const SRC = 'SysvarRent111111111111111111111111111111111', DST = 'SysvarC1ock11111111111111111111111111111111';
const mint = (supply, more = {}) => T.readMint({ owner: T.TOKEN, data: { parsed: { type: 'mint', info: { supply: String(supply), decimals: 6, mintAuthority: null, freezeAuthority: null, ...more } } } });
const curve = (start, mayhem = 0) => { const b = Buffer.alloc(82); b.writeBigUInt64LE(start, 40); b[81] = mayhem; return T.readCurve({ owner: T.PUMP, data: [b.toString('base64'), 'base64'] }); };
const bal = (i, owner, m = COIN) => ({ accountIndex: i, owner, mint: m, uiTokenAmount: { decimals: 6 } });
const tx = (outer, { inner = [], err = null, to = FRIEND } = {}) => T.readTransaction({ blockTime: 1, transaction: { message: { accountKeys: [{ pubkey: SRC }, { pubkey: DST }], instructions: outer } },
  meta: { err, preTokenBalances: [bal(0, DEV)], postTokenBalances: [bal(1, to)], innerInstructions: inner.length ? [{ instructions: inner }] : [] } });
const ix = (type, info, programId = T.TOKEN) => ({ programId, parsed: { type, info } });
const burn = (amount, m = COIN) => ix('burn', { account: SRC, authority: DEV, mint: m, amount: String(amount) });
const START = 10n ** 15n;

test('base58 round trip and reading pasted links', () => {
  assert.equal(T.encode58(T.decode58(T.INCINERATOR)), T.INCINERATOR);
  assert.equal(T.findAddress('https://pump.fun/coin/' + COIN + '?x=1'), COIN);
  const sig = T.encode58(Uint8Array.from({ length: 64 }, (_, i) => i + 1));
  assert.equal(T.findSignature('https://solscan.io/tx/' + sig), sig);
  assert.equal(T.findAddress(sig), null);
  assert.equal(T.findAddress('hello'), null);
});
test('coin with 42% burned', () => { const v = T.judgeCoin(mint(58n * 10n ** 13n), curve(START)); assert.equal(v.share, 42); assert.equal(T.amountText(v.burned, 6), '420,000,000'); });
test('nothing burned', () => assert.equal(T.judgeCoin(mint(START), curve(START)).burned, 0n));
test('tiny burns are not rounded to zero', () => { const v = T.judgeCoin(mint(START - 5n), curve(START)); assert.equal(T.shareText(v.share, v.burned), 'Under 0.01%'); });
test('nearly everything burned is not rounded to 100%', () => { const v = T.judgeCoin(mint(1000n), curve(START)); assert.equal(T.shareText(v.share, v.burned), '99.99%'); });
test('supply that grew is flagged', () => assert.equal(T.judgeCoin(mint(START + 1n), curve(START)).grew, true));
test('no percentage without a trusted start', () => { assert.equal(T.judgeCoin(mint(5), null).share, null); assert.equal(T.judgeCoin(mint(5), curve(START, 1)).share, null); });
test('a fake curve account is ignored', () => assert.equal(T.readCurve({ owner: DEV, data: [Buffer.alloc(82).toString('base64')] }), null));
test('Raydium LaunchLab pool gives the start, only for its own coin', () => {
  const b = Buffer.alloc(429); b.writeBigUInt64LE(START, 21); Buffer.from(T.decode58(COIN)).copy(b, 205);
  const acc = (owner) => ({ owner, data: [b.toString('base64'), 'base64'] });
  assert.equal(T.judgeCoin(mint(9n * 10n ** 14n), T.readLaunchLab(acc(T.LAUNCHLAB), COIN)).share, 10);
  assert.equal(T.readLaunchLab(acc(T.LAUNCHLAB), OTHER), null);
  assert.equal(T.readLaunchLab(acc(DEV), COIN), null);
  assert.equal(T.readLaunchLab(null, COIN), null);
});
test('a wallet is not a coin', () => assert.equal(T.readMint({ owner: '11111111111111111111111111111111', data: ['', 'base64'] }), null));

test('real burn', () => { const v = T.judgeTransaction(tx([burn(5e12)]), COIN); assert.equal(v.kind, 'burned'); assert.equal(v.by, DEV); assert.equal(T.amountText(v.amount, v.decimals), '5,000,000'); });
test('burnChecked inside another program, on Token-2022', () => { const v = T.judgeTransaction(tx([], { inner: [ix('burnChecked', { account: SRC, authority: DEV, mint: COIN, tokenAmount: { amount: '7000000', decimals: 6 } }, T.TOKEN_2022)] }), COIN); assert.equal(v.kind, 'burned'); assert.equal(v.amount, 7000000n); });
test('failed burn burned nothing', () => assert.equal(T.judgeTransaction(tx([burn(5)], { err: { x: 1 } }), COIN).kind, 'failed'));
test('burn of a different coin', () => assert.equal(T.judgeTransaction(tx([burn(5, OTHER)]), COIN).kind, 'other-coin'));
test('a transfer is not a burn', () => { const v = T.judgeTransaction(tx([ix('transfer', { source: SRC, destination: DST, authority: DEV, amount: '9' })]), COIN); assert.equal(v.kind, 'moved'); assert.equal(v.to, FRIEND); });
test('dead wallet is its own answer', () => assert.equal(T.judgeTransaction(tx([ix('transferChecked', { source: SRC, destination: DST, authority: DEV, mint: COIN, tokenAmount: { amount: '9', decimals: 6 } })], { to: T.INCINERATOR }), COIN).kind, 'dead-wallet'));
test('burn text from an unknown program is ignored', () => assert.equal(T.judgeTransaction(tx([ix('burn', { account: SRC, mint: COIN, amount: '5' }, DEV)]), COIN).kind, 'none'));
test('dead wallet balance', () => {
  assert.equal(T.readBalance(null), 0n);
  assert.equal(T.readBalance({ owner: T.TOKEN, data: { parsed: { info: { tokenAmount: { amount: '42' } } } } }), 42n);
  assert.throws(() => T.readBalance({ owner: DEV, data: ['', 'base64'] }));
});
