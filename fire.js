// The moving parts. 1,000 sparks: a flame while idle, a map of the supply after a check.
// One spark is 0.1% of the supply, so what burns on screen is the real number.
const N = 1000, COLS = 40, ROWS = 25;
const hash = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const ease = (t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

function sprite(stops, size = 64) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), r = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([at, color]) => r.addColorStop(at, color)); g.fillStyle = r; g.fillRect(0, 0, size, size); return c;
}

export function sparks(canvas, stage, still) {
  const g = canvas.getContext('2d');
  const hot = sprite([[0, 'rgba(255,244,214,1)'], [.18, 'rgba(255,170,70,.95)'], [.45, 'rgba(255,84,24,.42)'], [1, 'rgba(255,60,10,0)']]);
  const deep = sprite([[0, 'rgba(255,140,60,.95)'], [.3, 'rgba(240,66,16,.6)'], [1, 'rgba(160,20,0,0)']]);
  const cold = sprite([[0, 'rgba(190,200,210,.9)'], [.3, 'rgba(120,132,145,.4)'], [1, 'rgba(70,80,95,0)']]);
  const P = Array.from({ length: N }, (_, i) => ({ i, a: hash(i), b: hash(i + 5000), c: hash(i + 9000), x: 0, y: 0, fx: 0, fy: 0, push: 0 }));
  let W = 0, H = 0, D = 1, box = { x: 0, y: 0, w: 1, h: 1 }, mode = 'flame', opt = { heat: 1 }, t0 = -9, now = 0, mouse = { x: -999, y: -999 }, on = true;

  function size() {
    const r = canvas.getBoundingClientRect(), s = stage.getBoundingClientRect(); D = Math.min(devicePixelRatio || 1, 2);
    W = r.width; H = r.height; const w = Math.round(W * D), h = Math.round(H * D); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    box = { x: s.left - r.left, y: s.top - r.top, w: s.width, h: s.height };
  }
  function flameAt(p, t) {
    const sp = .16 + p.b * .2, u = (p.a + t * sp) % 1, h = box.h * (.6 + .4 * p.c) * (.75 + .25 * opt.heat), wide = Math.min(box.w * .27, box.h * .34);
    const body = Math.pow(Math.sin(Math.PI * Math.pow(u, .52)), .9) * (1 - u * .3), side = (p.b - .5) * 2;
    const sway = Math.sin(t * 2.1 + u * 5) * u * wide * .32 + Math.sin(t * 3.7 + p.i) * 3;
    return { x: box.x + box.w / 2 + Math.sign(side) * Math.pow(Math.abs(side), .75) * wide * body + sway, y: box.y + box.h * .97 - u * h - side * side * wide * .55 * (1 - u), u, core: 1 - Math.abs(side) };
  }
  function cellAt(p) {
    const moved = opt.moved || 0, gap = moved ? 3 : 0, cell = Math.min(box.w / (COLS + gap), box.h / ROWS), col = p.i % COLS, row = Math.floor(p.i / COLS);
    const left = box.x + (box.w - cell * (COLS + gap)) / 2, top = box.y + (box.h - cell * ROWS) / 2;
    return { x: left + (col + .5) * cell, y: top + (row + .5) * cell, cell };
  }
  // sparks nearest the top go first, with a ragged edge
  const order = P.map((p) => ({ i: p.i, k: Math.floor(p.i / COLS) + hash(p.i + 77) * 4.5 })).sort((a, b) => a.k - b.k), rank = []; order.forEach((o, n) => { rank[o.i] = n; });
  const sideOrder = P.map((p) => ({ i: p.i, k: -(p.i % COLS) + hash(p.i + 31) * .9 })).sort((a, b) => a.k - b.k), sideRank = []; sideOrder.forEach((o, n) => { sideRank[o.i] = n; });

  const put = (img, x, y, r, a) => { if (a > .01) { g.globalAlpha = Math.min(1, a); g.drawImage(img, x - r, y - r, r * 2, r * 2); } };
  function frame(t) {
    now = t; g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, W, H); const age = t - t0;
    for (const p of P) {
      const m = still ? 1 : ease((age - p.c * .35) / .9), near = Math.max(0, 1 - Math.hypot(p.x - mouse.x, p.y - mouse.y) / 80);
      p.push += (near - p.push) * .12; const kx = p.push * (p.x - mouse.x) * .35, ky = p.push * (p.y - mouse.y) * .35;
      if (mode === 'flame') {
        const f = flameAt(p, t), x = p.fx + (f.x - p.fx) * m, y = p.fy + (f.y - p.fy) * m; p.x = x; p.y = y; const a = Math.sin(Math.PI * Math.min(1, f.u * 1.04 + .02));
        g.globalCompositeOperation = 'lighter'; const r = (3 + 9 * (1 - f.u) * (.4 + f.core)) * (box.h / 420 * .5 + .55);
        put(opt.heat < .5 ? cold : f.u < .5 ? hot : deep, x + kx, y + ky, r, a * (opt.heat < .5 ? .35 : .8)); continue;
      }
      const c = cellAt(p), dot = c.cell * .3; let x = p.fx + (c.x - p.fx) * m, y = p.fy + (c.y - p.fy) * m;
      const n = rank[p.i], burns = n < opt.burned, dead = !burns && n < opt.burned + opt.dead, moves = opt.moved && sideRank[p.i] < opt.moved;
      if (moves) x += c.cell * 3 * (still ? 1 : ease((age - 1.3) / .9));
      p.x = x; p.y = y; x += kx; y += ky; g.globalCompositeOperation = 'source-over';
      if (burns) {
        const s = still ? 9 : age - 1.25 - (n / Math.max(1, opt.burned)) * 1.5 - p.b * .3;
        if (s < 0) { g.globalAlpha = 1; g.fillStyle = '#efe7de'; g.beginPath(); g.arc(x, y, dot, 0, 7); g.fill(); continue; }
        g.globalAlpha = .9; g.fillStyle = '#3b2a22'; g.beginPath(); g.arc(x, y, dot * .55, 0, 7); g.fill();
        g.globalCompositeOperation = 'lighter';
        const lap = 3.2 + p.a * 5, q = s < 1.9 ? s / 1.9 : ((s - 1.9) % lap) / 2.4, first = s < 1.9;
        if (s < .35) put(hot, x, y, c.cell * (1.6 + s * 4), 1 - s * 1.6);
        if (q < 1 && !still) put(q < .4 ? hot : deep, x + Math.sin(t * 2 + p.i) * 14 * q + (p.b - .5) * 40 * q, y - q * q * box.h * (first ? .6 : .35) - q * 24, c.cell * (first ? 1.1 : .7) * (1 - q * .5), (1 - q) * (first ? 1 : .55));
        put(deep, x, y, c.cell * .9, .16 + .12 * Math.sin(t * 3 + p.i));
      } else {
        const heat = p.push, wait = still || age > 1.3 + p.a * .6;
        g.globalAlpha = dead && wait ? .75 : .82 + .18 * Math.sin(t * 1.5 + p.a * 40);
        if (dead && wait) { g.strokeStyle = '#8b98a5'; g.lineWidth = Math.max(1, dot * .4); g.beginPath(); g.arc(x, y, dot * .75, 0, 7); g.stroke(); }
        else { g.fillStyle = moves && age > 1.3 ? '#ffb35c' : '#efe7de'; g.beginPath(); g.arc(x, y, dot * (1 + heat * .5), 0, 7); g.fill(); }
        if (heat > .05) { g.globalCompositeOperation = 'lighter'; put(hot, x, y, c.cell * 1.3, heat * .8); }
      }
    }
    g.globalAlpha = 1;
  }
  function set(next, o) { for (const p of P) { p.fx = p.x; p.fy = p.y; } mode = next; opt = o; t0 = now; if (still) { size(); frame(now); } }
  size();
  const track = (e) => { const r = canvas.getBoundingClientRect(); mouse = { x: e.clientX - r.left, y: e.clientY - r.top }; };
  addEventListener('pointermove', track, { passive: true }); addEventListener('pointerdown', track, { passive: true });
  addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') mouse = { x: -999, y: -999 }; });
  return { size, frame, get visible() { return on; }, set visible(v) { on = v; },
    flame: (heat = 1) => set('flame', { heat }),
    supply: ({ burned = 0, dead = 0, moved = 0 }) => set('grid', { burned: Math.min(N, burned), dead, moved }) };
}

// A low fire along the bottom of the screen. If the device can't draw it, the page works without it.
export function glow(canvas) {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: false, powerPreference: 'low-power' }); if (!gl) return null;
  const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const pr = gl.createProgram();
  gl.attachShader(pr, make(gl.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'));
  gl.attachShader(pr, make(gl.FRAGMENT_SHADER, `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 r;uniform float t,h;
float n2(vec2 p){p=fract(p*vec2(.1031,.1137));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*7.31);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(n2(i),n2(i+vec2(1,0)),f.x),mix(n2(i+vec2(0,1)),n2(i+vec2(1,1)),f.x),f.y);}
float fb(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*n(p);p=p*2.03+7.1;a*=.5;}return v;}
void main(){vec2 u=gl_FragCoord.xy/r.y;float y=gl_FragCoord.y/r.y;vec2 p=vec2(u.x*3.2,y*2.2-t*.42);
 float w=fb(p+vec2(fb(p*1.6+t*.12)*1.3,0.));float f=clamp(w*1.55-y*(3.4-1.7*h)-.32+.16*h,0.,1.);
 vec3 c=mix(vec3(.32,.03,.0),vec3(1.,.31,.07),smoothstep(.05,.5,f));c=mix(c,vec3(1.,.74,.36),smoothstep(.5,.95,f));
 c=mix(vec3(.33,.38,.44)*(.3+f),c,smoothstep(.1,.6,h));float a=smoothstep(0.,.45,f)*(.32+.22*h);gl_FragColor=vec4(c*a,a);}`));
  gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
  gl.useProgram(pr); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.bindAttribLocation(pr, 0, 'p'); gl.linkProgram(pr); gl.useProgram(pr); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const u = (k) => gl.getUniformLocation(pr, k), ur = u('r'), ut = u('t'), uh = u('h'); let heat = .55, goal = .55;
  return { set heat(v) { goal = v; },
    size() { const s = .4; canvas.width = Math.max(2, canvas.clientWidth * s); canvas.height = Math.max(2, canvas.clientHeight * s); gl.viewport(0, 0, canvas.width, canvas.height); },
    frame(t) { heat += (goal - heat) * .03; gl.uniform2f(ur, canvas.width, canvas.height); gl.uniform1f(ut, t % 600); gl.uniform1f(uh, heat); gl.drawArrays(gl.TRIANGLES, 0, 3); } };
}
