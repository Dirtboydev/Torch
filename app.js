import * as T from './lib.js?v=2';
import { HELIUS_KEY } from './config.js';
import { sparks, glow } from './fire.js?v=4';

// Tried in order. The key in config.js goes first: it handles more visitors and finds old burns.
// The free public servers are the backup, and they often can't find a transaction.
const SERVERS = [
  ...(HELIUS_KEY ? ['https://mainnet.helius-rpc.com/?api-key=' + encodeURIComponent(HELIUS_KEY.trim())] : []),
  'https://solana-rpc.publicnode.com',
  'https://rpc.nodeflare.app/solana/public',
  'https://api.mainnet-beta.solana.com',
];

// Burn transactions need the key: the public servers miss too many of them.
const CAN_READ_TX = !!HELIUS_KEY;

const $ = (id) => document.getElementById(id);
const cv = $('receipt'), g = cv.getContext('2d');
let current = null, run = 0;

/* ---------- network ---------- */
async function ask(server, method, params) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 9000);
  try {
    const r = await fetch(server, { method: 'POST', signal: stop.signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    if (j.error) throw new Error(j.error.message);
    if (!('result' in j)) throw new Error('empty answer');
    return j.result;
  } finally { clearTimeout(timer); }
}
// needAnswer: an empty result from one server is checked with the others before it is believed.
async function rpc(method, params, needAnswer = false) {
  let empty = false, last, main;
  for (const s of SERVERS) {
    try {
      const r = await ask(s, method, params), blank = r === null || r?.value === null;
      if (!blank || !needAnswer) return r;
      empty = true;
    } catch (e) { last = e; if (s === SERVERS[0]) main = e; }
  }
  // If the main server failed, a blank from a weaker one doesn't mean it isn't there.
  if (empty && !(main && HELIUS_KEY)) return null;
  if (main) last = main;
  throw new Error('offline', { cause: last });
}
const account = async (address, encoding, need) =>
  (await rpc('getAccountInfo', [address, { encoding, commitment: 'finalized' }], need))?.value || null;

/* ---------- one check ---------- */
class Problem extends Error {}

async function check(coinText, txText) {
  let mint = T.findAddress(coinText), sig = T.findSignature(txText) || T.findSignature(coinText);
  if (coinText.trim() && !mint && !T.findSignature(coinText)) throw new Problem('That coin address doesn’t look right. Copy the full contract address and paste it again.');
  if (txText.trim() && !sig) throw new Problem('That doesn’t look like a transaction. Paste the full signature, or a Solscan link to it.');
  if (!mint && !sig) throw new Problem(CAN_READ_TX ? 'Paste a coin address or a burn transaction first.' : 'Paste a coin address first.');

  if (sig && !CAN_READ_TX) throw new Problem('That’s a transaction. Paste the coin’s contract address instead.');

  let tx = null;
  if (sig) {
    const raw = await rpc('getTransaction', [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1, commitment: 'finalized' }], true);
    if (!raw) throw new Problem('Couldn’t find that transaction, so there’s no verdict on it. If it’s brand new, wait a minute and try again. Otherwise look it up on Solscan, or check the coin address by itself.');
    const t = T.readTransaction(raw);
    tx = { sig, time: t.time, ...T.judgeTransaction(t, mint) };
    mint ||= tx.mint;
    if (!mint) return { tx };
  }
  const info = T.readMint(await account(mint, 'jsonParsed', true));
  if (!info) throw new Problem('That address isn’t a Solana coin. It might be a wallet or a trading pair, so look for the contract address.');
  const [curveAt, metaAt] = await Promise.all([T.curveAddress(mint), T.metadataAddress(mint)]);
  const [pump, meta, dead] = await Promise.all([
    account(curveAt, 'base64').then(T.readCurve),
    account(metaAt, 'base64').then(T.readMetadata).catch(() => null),
    T.deadAccount(mint, info.program).then((a) => account(a, 'jsonParsed')).then(T.readBalance).catch(() => null),
  ]);
  // Not a pump.fun coin: look for a Raydium LaunchLab pool instead.
  const curve = pump || (await Promise.all(T.LAUNCHLAB_QUOTES.map(async (q) =>
    T.readLaunchLab(await account(await T.launchLabAddress(mint, q), 'base64'), mint)))).find(Boolean) || null;
  return { mint, info, curve, tx, verdict: T.judgeCoin(info, curve, dead), symbol: (info.symbol || meta?.symbol || '').slice(0, 16), name: (info.name || meta?.name || '').slice(0, 40) };
}

/* ---------- turning a check into words ---------- */
function describe(r) {
  const rows = [], add = (label, value, tone) => rows.push({ label, value, tone });
  const label = r.symbol ? '$' + r.symbol.replace(/^\$/, '') : r.mint ? T.short(r.mint) : 'Transaction';
  let title, note, share = null;
  const amt = (x) => T.amountText(x.amount, x.decimals ?? r.info?.decimals);
  if (r.info) {
    const v = r.verdict, d = r.info.decimals;
    if (v.known) {
      share = v.share;
      title = v.grew ? 'Supply went up, not down' : v.burned ? T.shareText(v.share, v.burned) + ' of supply burned' : 'Nothing burned';
      note = v.grew ? 'There are more tokens now than the launchpad recorded at the start.'
        : v.burned ? 'These tokens are destroyed. This counts burns by anyone, not only the dev.' : 'The full starting supply still exists.';
      add('Started with', T.amountText(v.start, d));
      if (v.burned) add('Burned', T.amountText(v.burned, d), 'hot');
    } else if (r.curve?.mayhem) {
      title = 'Mayhem Mode coin';
      note = 'pump.fun mints and burns extra supply on these by itself, so the total can’t prove a dev burn.' + (CAN_READ_TX ? ' Check the burn transaction.' : '');
    } else {
      title = 'Starting supply unknown';
      note = 'Torch can’t find a pump.fun or Raydium LaunchLab record for this coin, so the total alone can’t prove a burn.' + (CAN_READ_TX ? ' Check the burn transaction.' : '');
    }
    add('Exists now', T.amountText(r.info.supply, d));
    if (v.dead) add('Sitting in the dead wallet', T.amountText(v.dead, d));
    if (v.dead === null) add('Dead wallet', 'Couldn’t check');
    add('Can more be minted?', r.info.mintAuthority ? 'Yes' : 'No', r.info.mintAuthority ? 'bad' : '');
    if (r.info.freezeAuthority) add('Can holders be frozen?', 'Yes', 'bad');
    if (r.info.delegate) add('Can someone take holders’ tokens?', 'Yes', 'bad');
  }
  if (r.tx) {
    const t = r.tx, said = {
      burned: ['Real burn', 'Tokens were destroyed in this transaction.'],
      failed: ['Failed transaction', 'It didn’t go through, so nothing was burned.'],
      'other-coin': ['Burned a different coin', 'This transaction burned something, but not the coin you entered.'],
      'dead-wallet': ['Sent to the dead wallet', 'Out of reach, but still counted in the supply.'],
      moved: ['Not a burn', 'Tokens only moved to another account. They still exist.'],
      none: ['Not a burn', 'No tokens of this coin were burned here.'],
    }[t.kind];
    if (t.kind !== 'burned' || !r.verdict?.known) { title = said[0]; note = said[1]; if (t.kind !== 'burned') share = null; }
    add('This transaction', said[0], t.kind === 'burned' ? 'hot' : 'bad');
    if (t.amount) add(t.kind === 'burned' ? 'Burned in it' : t.kind === 'moved' && t.count > 1 ? 'First amount moved' : 'Amount', amt(t), t.kind === 'burned' ? 'hot' : '');
    if (t.by) add(t.kind === 'burned' ? 'Burned by' : 'Sent by', T.short(t.by));
    if (t.kind === 'moved') add('Went to', T.short(t.to));
    if (t.time) add('When', new Date(t.time * 1000).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC');
  }
  return { label, name: r.name || '', mint: r.mint || '', title, note, share, rows, at: new Date() };
}

/* ---------- the receipt picture (this is also the file people share) ---------- */
const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
function fit(text, width, size, weight = 600) {
  do { g.font = `${weight} ${size}px "Schibsted Grotesk",system-ui,sans-serif`; } while (g.measureText(text).width > width && --size > 14);
  while (g.measureText(text).width > width && text.length > 4) text = text.slice(0, -2) + '…';
  return text;
}
const logo = new Image(); logo.src = 'logo.png';
function draw(d) {
  const W = 1200, H = 675; g.clearRect(0, 0, W, H);
  g.fillStyle = '#181311'; g.fillRect(0, 0, W, H);
  // paper, with its right edge burned back further the more supply is gone
  const eat = d.share >= 0.01 ? 40 + Math.min(1, d.share / 100) * 250 : 0, edge = W - 36 - eat, pts = [];
  for (let i = 0; i <= 90; i++) pts.push([edge + (eat ? Math.sin(i * .31) * 13 + Math.sin(i * .11 + 1) * 20 + (rnd(i) - .5) * 13 : 0), 36 + i * (H - 72) / 90]);
  const shape = (o) => { g.beginPath(); g.moveTo(36, 36); pts.forEach(([x, y]) => g.lineTo(x + o, y)); g.lineTo(36, H - 36); g.closePath(); };
  if (eat) {
    shape(26); g.fillStyle = '#3a1508'; g.fill(); shape(15); g.fillStyle = '#ff5a1f'; g.fill(); shape(7); g.fillStyle = '#2a1a13'; g.fill();
    for (let i = 0; i < 46; i++) { g.fillStyle = rnd(i) > .45 ? '#ff5a1f' : '#8f3514'; const s = 2 + rnd(i + 99) * 5; g.fillRect(edge + 40 + rnd(i + 7) * (eat + 10) * .8, 50 + rnd(i + 31) * (H - 100), s, s); }
  }
  shape(0); g.fillStyle = '#e9e2da'; g.fill();
  const L = 78, ink = '#1d1613', soft = '#6b5d54', room = edge - L - 60, small = (t, x, y, c = soft, s = 21) => { g.fillStyle = c; g.font = `500 ${s}px "Schibsted Grotesk",system-ui,sans-serif`; g.fillText(t, x, y); };
  g.textBaseline = 'alphabetic'; if (logo.complete && logo.naturalWidth) g.drawImage(logo, L - 10, 52, 58, 58);
  g.fillStyle = ink; g.font = '700 30px "Schibsted Grotesk",system-ui,sans-serif'; g.fillText('Torch', L + 56, 93); small('Burn receipt', L + 150, 92);
  g.fillStyle = ink; g.fillText(fit(d.label, room * .5, 38, 700), L, 168);
  if (d.mint) small(room > 700 ? d.mint : T.short(d.mint), L, 200, soft, 19);
  g.fillStyle = ink; g.fillText(fit(d.title, room, 76, 700), L, 288);
  g.fillStyle = soft; g.fillText(fit(d.note, room, 23, 500), L, 326);
  // the full list is on the page; the picture keeps the eight that matter most
  let rows = d.rows.filter((r) => r.value !== d.title);
  for (const skip of ['Exists now', 'Started with', 'When']) if (rows.length > 8) rows = rows.filter((r) => r.label !== skip);
  const cols = 2, cw = room / cols, per = Math.ceil(rows.length / cols), rh = Math.min(66, 250 / per);
  rows.forEach((r, i) => { const x = L + Math.floor(i / per) * cw, y = 378 + (i % per) * rh;
    small(r.label, x, y, soft, 18); g.fillStyle = r.tone === 'hot' ? '#c93a08' : r.tone === 'bad' ? '#a3210f' : ink; g.fillText(fit(r.value, cw - 24, 25, 700), x, y + 27); });
  small('Checked ' + d.at.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC. ' + location.host, L, H - 54, soft, 18);
  cv.setAttribute('aria-label', `${d.label}: ${d.title}. ${d.note} ` + d.rows.map((r) => r.label + ' ' + r.value).join('. '));
}

/* ---------- page ---------- */
const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
const show = sparks($('sparks'), $('stage'), still), fire = glow($('fire'));
const status = (t, bad) => { $('status').textContent = t; $('status').className = bad ? 'bad' : ''; };
let counting = 0;
function headline(big, text, note, number) {
  cancelAnimationFrame(counting); $('big').className = number == null ? 'words' : ''; $('text').textContent = text; $('note').textContent = note;
  if (number == null || still) { $('big').textContent = big; return; }
  const from = performance.now() + 1100;
  const tick = (t) => { const k = Math.min(1, Math.max(0, (t - from) / 1500)), e = 1 - Math.pow(1 - k, 3);
    $('big').textContent = k >= 1 ? big : (number * e).toFixed(number < 10 ? 2 : 1) + '%'; if (k < 1) counting = requestAnimationFrame(tick); };
  $('big').textContent = '0%'; counting = requestAnimationFrame(tick);
}
const DEMO = {
  destroyed: ['Destroyed', 'The tokens stop existing and the supply drops. This is a real burn.', { burned: 420 }, 1],
  dead: ['Sent to the dead wallet', 'Nobody can spend them, but they still count in the supply.', { dead: 420 }, .35],
  moved: ['Moved to another wallet', 'They can still be sold. This is not a burn.', { moved: 425 }, .2],
};
function demo(k) {
  const [big, note, dots, heat] = DEMO[k]; current = null; $('result').hidden = true; status('');
  document.querySelectorAll('#demos button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.demo === k));
  show.supply(dots); if (fire) fire.heat = heat; headline(big, 'Example, not a real coin', note); $('scale').hidden = false;
}
document.querySelectorAll('#demos button').forEach((b) => { b.onclick = () => demo(b.dataset.demo); });

function reveal(r, d) {
  document.querySelectorAll('#demos button').forEach((b) => b.setAttribute('aria-pressed', false));
  const bad = r.tx && r.tx.kind !== 'burned', v = r.verdict;
  if (!bad && v?.known && !v.grew) {
    const per = v.start / 1000n, burned = Math.round(Number(v.burned) / Number(per)), dead = v.dead ? Math.round(Number(v.dead) / Number(per)) : 0;
    show.supply({ burned, dead }); $('scale').hidden = false; if (fire) fire.heat = v.burned ? .6 + Math.min(.4, d.share / 60) : .12;
    headline(T.shareText(v.share, v.burned), `of ${d.label} supply burned`, v.burned && !burned ? 'Too small to light up a single spark.' : d.note, v.burned && d.share >= .01 ? d.share : null);
    if (d.share < .01) $('big').className = '';
  } else { show.flame(bad || v?.grew || !r.tx ? 0 : 1); $('scale').hidden = true; if (fire) fire.heat = bad || !r.tx ? .05 : 1; headline(d.title, d.label, d.note); }
}
function facts(d) {
  $('facts').replaceChildren(...d.rows.map((r) => { const x = document.createElement('div'), a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = r.label; b.textContent = r.value; if (r.tone) b.className = r.tone; x.append(a, b); return x; }));
}
const link = () => { const u = new URL(location.href.split(/[?#]/)[0]); if (current?.mint) u.searchParams.set('coin', current.mint); if (current?.tx) u.searchParams.set('tx', current.tx.sig); return u.href; };
async function go() {
  const id = ++run, b = $('go'); b.disabled = true; b.textContent = 'Checking'; status('Reading the blockchain…'); if (fire) fire.heat = 1;
  try {
    const r = await check($('coin').value, $('tx').value); if (id !== run) return;
    current = r; const d = describe(r); if (r.mint && !T.findAddress($('coin').value)) { $('coin').value = r.mint; }
    if (r.tx && !$('tx').value.trim()) $('tx').value = r.tx.sig;
    reveal(r, d); draw(d); facts(d); $('result').hidden = false;
    $('scan').href = 'https://solscan.io/' + (r.tx ? 'tx/' + r.tx.sig : 'token/' + r.mint);
    status(''); $('said').textContent = d.title + '. ' + d.note; try { history.replaceState(null, '', link()); } catch {}
    if (innerWidth < 900) $('stage').scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
  } catch (e) {
    if (id !== run) return;
    current = null; $('result').hidden = true; $('scale').hidden = true; show.flame(1); if (fire) fire.heat = .55; headline('', '', '');
    status(e instanceof Problem ? e.message : 'Couldn’t get an answer from Solana, so there’s no result. Try again in a moment.' + (e.cause ? ' (' + String(e.cause.message).slice(0, 90) + ')' : ''), true);
  } finally { if (id === run) { b.disabled = false; b.textContent = 'Check it'; } }
}
$('form').addEventListener('submit', (e) => { e.preventDefault(); document.activeElement?.blur?.(); go(); });
document.querySelectorAll('[data-coin]').forEach((b) => { b.onclick = () => { $('coin').value = b.dataset.coin; $('tx').value = ''; go(); }; });
$('save').onclick = () => cv.toBlob((blob) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'torch-receipt.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); });
$('copy').onclick = async () => { try { await navigator.clipboard.writeText(link()); $('copy').textContent = 'Link copied'; } catch { $('copy').textContent = 'Copy it from the address bar'; } setTimeout(() => { $('copy').textContent = 'Copy link'; }, 2500); };

/* ---------- one loop for everything that moves ---------- */
const layout = () => { show.size(); fire?.size(); if (still) { fire?.frame(3); show.frame(3); } };
new ResizeObserver(layout).observe($('hero')); layout();
let seen = true; new IntersectionObserver((e) => { seen = e[0].isIntersecting; }).observe($('hero'));
if (!still) { let k = 0; const loop = (t) => { requestAnimationFrame(loop); if (!seen || document.hidden) return; show.frame(t / 1000); if (k++ % 2 === 0) fire?.frame(t / 1000); }; requestAnimationFrame(loop); }

$('txbox').hidden = !CAN_READ_TX;
const q = new URLSearchParams(location.search); $('coin').value = q.get('coin') || ''; $('tx').value = CAN_READ_TX ? q.get('tx') || '' : ''; if ($('tx').value) $('txbox').open = true;
if ($('coin').value || $('tx').value) go();
