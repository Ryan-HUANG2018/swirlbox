{
  'use strict';
  const $ = id => document.getElementById(id), root = document.documentElement;
  const store = { get(k) { try { return localStorage.getItem('flowlab-' + k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem('flowlab-' + k, v); } catch (e) { /* private mode */ } } };
  const NX = 480, NY = 192, D = 32, shapes = createShapes(NX, NY);
  const LABZONE = [50, 36, 330, 156];
  let lang = store.get('lang') || ((navigator.language || 'zh').startsWith('zh') ? 'zh' : 'en');
  const tr = (zh, en) => (lang === 'zh' ? zh : en);
  const stars = JSON.parse(store.get('stars') || '{}');

  /* ---------- the solver runs in a worker built from the same source files ---------- */
  function workerMain() {
    let lab = null, scenes = null, scene = null;
    self.onmessage = e => {
      const m = e.data;
      if (m.t === 'bench') {
        const c = makeCase(m.name, m.res, createFlowSolver, FLOW_KERNEL, true); let last = 0;
        const go = () => { const p = c.advance(400); if (p < 1) { if (Date.now() - last > 150) { last = Date.now(); self.postMessage({ t: 'progress', p }); } setTimeout(go, 0); } else self.postMessage({ t: 'result', name: m.name, r: c.result() }); };
        go(); return;
      }
      if (m.scene) { if (!scenes) scenes = createScenes(createFlowSolver, FLOW_KERNEL); scene = scenes.load(m.scene, m.par); }
      else if (m.load !== undefined) scene = null;
      else if (scene && m.par) scene.set(m.par);
      if (scene) {
        if (m.touch) for (const q of m.touch) scene.touch(...q); if (m.act && scene.act) scene.act(m.act);
        const t0 = performance.now(); let ok = true, n = 0;
        const slowFlow = scene.pace || 2, most = m.budget * (scene.pace ? 1.5 : 1); // very slow flows need many steps per picture
        while (ok && n < m.steps * slowFlow && performance.now() - t0 < most) { ok = scene.run(20); n += 20; }
        if (!ok) scene = scenes.load(m.sname, m.now);
        scenes.pack(m.out, m.uv); const s = scene.stats(), trace = Float32Array.from(s.line);
        self.postMessage({ t: 'frame', ok, n, U: scene.U, out: m.out, uv: m.uv, seq: m.seq, stats: s, trace, dots: [], draw: scene.draw(), G: { nx: scene.nx, ny: scene.ny, open: !!scene.open, wall: !!scene.wall } }, [m.out.buffer, m.uv.buffer, trace.buffer]); return;
      }
      if (!lab) lab = createLab(createFlowSolver, FLOW_KERNEL);
      if (m.load !== undefined) lab.load(m.load);
      if (m.re) lab.setRe(m.re);
      if (m.phi) lab.setPhi(m.phi);
      const t0 = performance.now(), a = lab.stats().step; let ok = true, n = 0;
      const max = m.steps ? Math.max(20, Math.round(m.steps * 0.1 / lab.U / 20) * 20) : 0;
      while (ok && n < max && performance.now() - t0 < m.budget) { ok = lab.run(20); n += 20; }
      lab.pack(m.out, m.uv);
      const trace = Float32Array.from(lab.trace);
      self.postMessage({ t: 'frame', ok, n, U: lab.U, out: m.out, uv: m.uv, seq: m.seq, stats: lab.stats(), trace, dots: lab.dots.map(d => [d[0], d[1]]), draw: null, G: { nx: 480, ny: 192, open: true } }, [m.out.buffer, m.uv.buffer, trace.buffer]);
    };
  }
  const source = [createFlowSolver, ROMA, createStencil, createFlag, createSwimmer, createCells, createScenes, createShapes, createLevels, createLab, makeCase].map(String).join('\n') + '\nvar FLOW_KERNEL=' + JSON.stringify(FLOW_KERNEL) + ';(' + workerMain + ')();';
  const newWorker = () => new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));
  let worker = null, workerError = ''; try { worker = newWorker(); } catch (e) { workerError = e.message || 'Worker'; }

  /* ---------- state ---------- */
  let view = 'lab', level = null, mode = 0, paused = false, streaks = true, tool = 'pen', lastPreset = null;
  let phi = shapes.empty(), cargo = null, cargoArea = 0, undoStack = [], inkUsed = 0, seq = 0, touched = false;
  let send = { load: null }, busy = false, frame = null, stats = null, uv = new Float32Array(2 * NX * NY), out = new Float32Array(4 * NX * NY);
  let scene = null, par = {}, draw = null, G = { nx: NX, ny: NY, open: true }, touches = [], lastN = 20;
  const LEV = createLevels(), LV = LEV.levels, zone = () => (level ? LV[level].zone : LABZONE);

  /* ---------- drawing the water ---------- */
  const field = $('field'), over = $('over'), ctx = over.getContext('2d'), trail = document.createElement('canvas'), tctx = trail.getContext('2d');
  const gl = field.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false });
  let prog, U = {}, W = 1, H = 1, S = 1, X0 = 0, Y0 = 0, dpr = 1;
  const FS = `#version 300 es
  precision highp float; precision highp sampler2D;
  uniform sampler2D F; uniform vec2 org; uniform float s, h; uniform int mode; uniform ivec2 dim;
  uniform vec3 ground, posA, posB, negA, negB, body, edge; out vec4 o;
  vec4 at(ivec2 p){ return texelFetch(F, clamp(p, ivec2(0), dim - 1), 0); }
  vec4 w4(float t){ float a=1.-t; return vec4(a*a*a, 3.*t*t*t-6.*t*t+4., 3.*a*a*a-6.*a*a+4., t*t*t)/6.; }
  void main(){
    vec2 p = org + vec2(gl_FragCoord.x, gl_FragCoord.y)/s - .5, f = fract(p); ivec2 i = ivec2(floor(p));
    vec4 wx = w4(f.x), wy = w4(f.y); vec3 v = vec3(0.);
    for(int b=0;b<4;b++) for(int a=0;a<4;a++) v += at(i+ivec2(a-1,b-1)).rgb*wx[a]*wy[b];
    float d = mix(mix(at(i).a, at(i+ivec2(1,0)).a, f.x), mix(at(i+ivec2(0,1)).a, at(i+ivec2(1,1)).a, f.x), f.y);
    vec3 c;
    if(mode==1){ float t = clamp(v.g/1.8, 0., 1.); // viridis, polynomial fit after Matt Zucker
      c = vec3(.2777,.0054,.3341)+t*(vec3(.1051,1.4046,1.3846)+t*(vec3(-.3309,.2148,.0951)+t*(vec3(-4.6342,-5.7991,-19.3324)+t*(vec3(6.2283,14.1799,56.6906)+t*(vec3(4.7764,-13.7451,-65.3530)+t*vec3(-5.4355,4.6459,26.3124)))))); c = clamp(c, 0., 1.); }
    else { float q = mode==0 ? v.r*.36 : v.b*.75; float a = 1.-exp(-abs(q)); vec3 A = q>0.?posA:negA, B = q>0.?posB:negB;
      c = a<.6 ? mix(ground, A, a/.6) : mix(A, B, (a-.6)/.4); }
    c = mix(body, c, clamp(d*s+.5, 0., 1.));
    vec2 e = org + vec2(gl_FragCoord.x, gl_FragCoord.y)/s; if(e.x<0.||e.y<0.||e.x>float(dim.x)||e.y>float(dim.y)) c = edge;
    o = vec4(c, 1.);
  }`;
  if (gl) {
    const sh = (t, src) => { const x = gl.createShader(t); gl.shaderSource(x, src); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(x)); return x; };
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position = vec4(p*2.-1., 0., 1.); }'));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog); gl.useProgram(prog);
    for (const k of ['F', 'org', 's', 'h', 'mode', 'dim', 'ground', 'posA', 'posB', 'negA', 'negB', 'body', 'edge']) U[k] = gl.getUniformLocation(prog, k);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, NX, NY, 0, gl.RGBA, gl.FLOAT, null);
  }
  const PAL = {
    light: { ground: [251, 250, 247], posA: [226, 122, 64], posB: [128, 48, 12], negA: [36, 164, 150], negB: [4, 70, 64], body: [23, 25, 28], edge: [232, 226, 216] },
    dark: { ground: [5, 11, 19], posA: [226, 112, 58], posB: [255, 214, 186], negA: [24, 168, 156], negB: [190, 255, 247], body: [232, 241, 245], edge: [20, 30, 41] }
  };
  const dark = () => root.dataset.look !== 'light';
  function resize() {
    const r = $('tank').getBoundingClientRect(); if (!r.width) return;
    dpr = Math.min(2, devicePixelRatio || 1); W = Math.round(r.width * dpr); H = Math.round(r.height * dpr);
    for (const c of [field, over, trail]) { c.width = W; c.height = H; }
    if (G.open) { S = Math.max(W / 410, H / G.ny); X0 = Math.min(18, Math.max(0, (410 - W / S) / 2)); }
    else { S = Math.min(W / G.nx, H / G.ny); X0 = (G.nx - W / S) / 2; }
    Y0 = (G.ny - H / S) / 2;
    const t = $('trace'), q = t.getBoundingClientRect(); t.width = q.width * dpr; t.height = q.height * dpr;
    paint();
  }
  const sx = x => (x - X0) * S, sy = y => H - (y - Y0) * S; // cells -> pixels
  function paint() {
    if (!gl) { paintPlain(); return paintOver(); }
    const pal = { ...PAL[dark() ? 'dark' : 'light'] }; if (G.wall) pal.body = pal.edge;
    gl.viewport(0, 0, W, H);
    if (frame && frame.length) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NX, NY, gl.RGBA, gl.FLOAT, frame);
    gl.uniform2f(U.org, X0, Y0); gl.uniform1f(U.s, S); gl.uniform1i(U.mode, mode); gl.uniform2i(U.dim, G.nx, G.ny);
    for (const k in pal) gl.uniform3f(U[k], ...pal[k].map(v => v / 255));
    gl.drawArrays(gl.TRIANGLES, 0, 3); paintOver();
  }
  let plain = null; // fallback without WebGL2: one pixel per cell, scaled up
  function paintPlain() {
    const c = field.getContext('2d'); if (!c || !frame || !frame.length) return;
    if (!plain) { plain = document.createElement('canvas'); plain.width = NX; plain.height = NY; }
    const p = plain.getContext('2d'), im = p.createImageData(NX, NY), P = PAL[dark() ? 'dark' : 'light'];
    for (let k = 0; k < NX * NY; k++) {
      if (k % NX >= G.nx || k / NX >= G.ny) continue;
      const q = mode === 0 ? frame[4 * k] * 0.36 : mode === 2 ? frame[4 * k + 2] * 0.75 : -frame[4 * k + 1], a = 1 - Math.exp(-Math.abs(q)), A = q > 0 ? P.posA : P.negA, o = 4 * ((NY - 1 - (k / NX | 0)) * NX + k % NX);
      for (let z = 0; z < 3; z++) im.data[o + z] = frame[4 * k + 3] < 0 ? P.body[z] : P.ground[z] + (A[z] - P.ground[z]) * a;
      im.data[o + 3] = 255;
    }
    p.putImageData(im, 0, 0); c.clearRect(0, 0, W, H); c.imageSmoothingEnabled = true; c.drawImage(plain, 0, NY - G.ny, G.nx, G.ny, sx(0), sy(G.ny), G.nx * S, G.ny * S);
  }

  /* tracer particles, moved with the computed velocity */
  const P = 900, px = new Float32Array(P), py = new Float32Array(P);
  for (let k = 0; k < P; k++) { px[k] = Math.random() * 420; py[k] = Math.random() * NY; }
  let flow = null;
  function vel(x, y, c) {
    const i = Math.max(0, Math.min(G.nx - 2, Math.floor(x - 0.5))), j = Math.max(0, Math.min(G.ny - 2, Math.floor(y - 0.5))), a = x - 0.5 - i, b = y - 0.5 - j, k = 2 * (j * NX + i) + c;
    return (1 - a) * (1 - b) * flow[k] + a * (1 - b) * flow[k + 2] + (1 - a) * b * flow[k + 2 * NX] + a * b * flow[k + 2 * NX + 2];
  }
  function moveTracers(cells) {
    tctx.globalCompositeOperation = 'destination-out'; tctx.fillStyle = 'rgba(0,0,0,.09)'; tctx.fillRect(0, 0, W, H);
    tctx.globalCompositeOperation = 'source-over'; tctx.strokeStyle = dark() ? 'rgba(195,207,216,.5)' : 'rgba(23,25,28,.4)'; tctx.lineWidth = 1.1 * dpr; tctx.beginPath();
    const some = Math.max(260, Math.min(P, W / dpr * 0.75)); // fewer on small screens
    for (let k = 0; k < some; k++) {
      const x = px[k], y = py[k], mx = x + 0.5 * cells * vel(x, y, 0), my = y + 0.5 * cells * vel(x, y, 1);
      const nx = x + cells * vel(mx, my, 0), ny = y + cells * vel(mx, my, 1), c = Math.floor(ny) * NX + Math.floor(nx);
      if (!(nx < (G.open ? 418 : G.nx) && nx > 0 && ny > 0 && ny < G.ny) || frame[4 * c + 3] < 0.2 || Math.random() < 0.002) { px[k] = G.open && Math.random() < 0.7 ? Math.random() * 6 : Math.random() * (G.open ? 400 : G.nx); py[k] = Math.random() * G.ny; continue; }
      tctx.moveTo(sx(x), sy(y)); tctx.lineTo(sx(nx), sy(ny)); px[k] = nx; py[k] = ny;
    }
    tctx.stroke();
  }
  let pointer = null, down = false, dots = [];
  function paintBodies() {
    const gold = dark() ? '#e3b341' : '#e0a526', ink = dark() ? '#e8f1f5' : '#17191c', c = ctx;
    c.lineJoin = c.lineCap = 'round'; const path = (p, off) => { for (let k = 0; k < p.length; k += 2) c.lineTo(sx(p[k] + off), sy(p[k + 1])); };
    for (const [x, y] of draw.flags || []) {
      c.strokeStyle = ink; c.lineWidth = Math.max(2.4 * dpr, 2 * S); c.beginPath(); for (let k = 0; k < x.length; k++) c.lineTo(sx(x[k]), sy(y[k])); c.stroke();
      c.fillStyle = gold; c.beginPath(); c.arc(sx(x[0]), sy(y[0]), 2.6 * S, 0, 7); c.fill();
    }
    if (draw.hold) { c.strokeStyle = gold; c.lineWidth = 1.5 * dpr; c.beginPath(); c.arc(sx(draw.hold[0]), sy(draw.hold[1]), 6 * S, 0, 7); c.stroke(); }
    for (const e of draw.food || []) { c.fillStyle = gold; c.beginPath(); c.arc(sx(e[0]), sy(e[1]), 1.9 * S, 0, 7); c.fill(); }
    for (const [l, r] of draw.fish || []) {
      c.fillStyle = ink; c.beginPath(); path(l, 0); path(r, 0); c.closePath(); c.fill();
      const n = r.length; c.beginPath(); c.arc(sx((l[2] + r[n - 4]) / 2), sy((l[3] + r[n - 3]) / 2), Math.hypot(l[2] - r[n - 4], l[3] - r[n - 3]) / 2 * S, 0, 7); c.fill(); // round nose
      c.fillStyle = dark() ? '#070b12' : '#fbfaf7'; // eyes
      for (const [a, b] of [[l[4], l[5]], [r[n - 6], r[n - 5]]]) { const mx = (l[4] + r[n - 6]) / 2, my = (l[5] + r[n - 5]) / 2; c.beginPath(); c.arc(sx(mx + 0.55 * (a - mx)), sy(my + 0.55 * (b - my)), 0.62 * S, 0, 7); c.fill(); }
    }
    if (draw.ink) {
      const cols = draw.face ? [gold, dark() ? '#a8431a' : '#7c2f0c'] : [dark() ? '#3fe0d0' : '#0e8a7e', gold, dark() ? '#f2a57e' : '#c65a1e'], a = Math.max(1.6 * dpr, 0.86 * S), xy = draw.ink;
      cols.forEach((col, q) => { c.fillStyle = col; for (let k = 0; k < draw.kind.length; k++) if (draw.kind[k] === q) c.fillRect(sx(xy[2 * k]) - a / 2, sy(xy[2 * k + 1]) - a / 2, a, a); });
      const [x, y, r] = draw.rod; c.fillStyle = ink; c.beginPath(); c.arc(sx(x), sy(y), r * S, 0, 7); c.fill();
    }
    if (draw.ball) {
      const [x, y, r, t] = draw.ball, X = sx(x), Y = sy(y), n = Math.hypot(...draw.force), z = Math.min(1, 60 / Math.max(1e-6, n * 16)) * 16;
      c.strokeStyle = dark() ? '#070b12' : '#fbfaf7'; c.lineWidth = 1.6 * S; for (const q of [0, 2.0944, 4.1888]) { c.beginPath(); c.moveTo(X, Y); c.lineTo(X + 0.8 * r * S * Math.cos(t + q), Y - 0.8 * r * S * Math.sin(t + q)); c.stroke(); }
      if (n > 0.05) { // arrow: force from the water on the ball
        const ex = X + draw.force[0] * z * S, ey = Y - draw.force[1] * z * S, g = Math.atan2(ey - Y, ex - X), h = 5 * S; c.strokeStyle = c.fillStyle = gold; c.lineWidth = 2 * S; c.beginPath(); c.moveTo(X, Y); c.lineTo(ex, ey); c.stroke();
        c.beginPath(); c.moveTo(ex + h * Math.cos(g), ey + h * Math.sin(g)); c.lineTo(ex + h * Math.cos(g + 2.3), ey + h * Math.sin(g + 2.3)); c.lineTo(ex + h * Math.cos(g - 2.3), ey + h * Math.sin(g - 2.3)); c.fill();
      }
    }
    if (draw.cells) {
      c.save(); c.beginPath(); c.rect(sx(0), sy(G.ny), G.nx * S, G.ny * S); c.clip(); c.lineWidth = Math.max(1.4 * dpr, 0.9 * S);
      for (const [p, hard] of draw.cells) for (const off of [0, -draw.wrap, draw.wrap]) {
        if (p[0] + off < -30 || p[0] + off > G.nx + 30) continue;
        c.beginPath(); path(p, off); c.closePath(); c.fillStyle = hard ? 'rgba(227,179,65,.55)' : dark() ? 'rgba(232,92,74,.6)' : 'rgba(200,52,40,.55)'; c.strokeStyle = hard ? gold : dark() ? '#ff9c8a' : '#9c2217'; c.fill(); c.stroke();
      }
      c.restore();
    }
    if (pointer && scene !== 'fish' && scene !== 'unmix' && scene !== 'ball' && !draw.hold) { c.strokeStyle = scene === 'heat' ? (par.brush === 'cold' ? '#3fe0d0' : '#f2a57e') : ink; c.globalAlpha = down ? 1 : 0.5; c.lineWidth = 1.5 * dpr; c.beginPath(); c.arc(sx(pointer[0]), sy(pointer[1]), (scene === 'heat' ? 9 : 12) * S, 0, 7); c.stroke(); c.globalAlpha = 1; }
  }
  function paintOver() {
    ctx.clearRect(0, 0, W, H);
    if (streaks) ctx.drawImage(trail, 0, 0);
    const gold = dark() ? '#e3b341' : '#e0a526', ink = dark() ? '#e8f1f5' : '#17191c', L = level && LV[level];
    if (scene) { if (draw) paintBodies(); return; }
    if (L || down) { // where drawing is allowed
      const z = zone(); ctx.strokeStyle = ink; ctx.globalAlpha = 0.45; ctx.lineWidth = dpr; ctx.setLineDash([6 * dpr, 6 * dpr]);
      ctx.strokeRect(sx(z[0]), sy(z[3]), (z[2] - z[0]) * S, (z[3] - z[1]) * S); ctx.setLineDash([]); ctx.globalAlpha = 1;
    }
    if (L) for (const c of L.cargo) { ctx.fillStyle = gold; ctx.beginPath(); shapes.outline(...c).forEach(([x, y]) => ctx.lineTo(sx(x), sy(y))); ctx.fill(); }
    if (L && L.gate) {
      const [gx, a, b] = L.gate, [fx, c, d] = L.from; ctx.fillStyle = gold; ctx.strokeStyle = ink; ctx.lineWidth = dpr;
      const post = (x, y) => { ctx.beginPath(); ctx.arc(sx(x), sy(y), 4 * S, 0, 7); ctx.fill(); ctx.stroke(); };
      ctx.globalAlpha = 0.35; ctx.fillRect(sx(gx - 2), sy(b), 4 * S, (b - a) * S); ctx.globalAlpha = 1; post(gx, a); post(gx, b);
      ctx.fillStyle = ink; for (const p of dots) { ctx.beginPath(); ctx.arc(sx(p[0]), sy(p[1]), 1.5 * S, 0, 7); ctx.fill(); }
      ctx.fillRect(sx(fx - 3), sy(d), 3 * S, (d - c) * S);
    }
    if (pointer && view !== 'accuracy') { ctx.strokeStyle = ink; ctx.lineWidth = 1.5 * dpr; ctx.beginPath(); ctx.arc(sx(pointer[0]), sy(pointer[1]), +$('width').value * S, 0, 7); ctx.stroke(); }
  }

  /* ---------- the loop ---------- */
  let held = null;
  function tick() {
    requestAnimationFrame(tick);
    if (!worker || busy || view === 'accuracy' || document.hidden) return;
    if (scene && (down || held)) { const q = pointer || held, h = held || q; touches.push([q[0], q[1], (q[0] - h[0]) / lastN, (q[1] - h[1]) / lastN, down]); held = down ? q : null; }
    if (touches.length) { send.touch = touches; touches = []; }
    const change = send; if (paused && !Object.keys(change).length) return;
    send = {}; busy = true;
    const measuring = !scene && stats && !stats.done && (level || (!touched && stats.progress < 0.3)); // also hurry through the first seconds
    worker.postMessage({ ...change, sname: scene, now: par, seq, out, uv, steps: paused ? 0 : measuring ? 40 : 20, budget: measuring ? 26 : 15 }, [out.buffer, uv.buffer]);
  }
  if (worker) worker.onmessage = e => {
    const m = e.data; busy = false; out = m.out; uv = m.uv;
    if (m.seq !== seq) return; // answer to a level that was left already
    frame = out; flow = uv; stats = m.stats; dots = m.dots; draw = m.draw; if (m.n) lastN = m.n;
    if (m.G.nx !== G.nx || m.G.ny !== G.ny) { G = m.G; for (let k = 0; k < P; k++) { px[k] = Math.random() * G.nx; py[k] = Math.random() * G.ny; } resize(); } G = m.G;
    if (!m.ok) toast(tr('这一下算崩了，水流已经从头开始。', 'The computation broke down there. The flow has restarted.'));
    if (streaks && scene !== 'unmix') moveTracers(m.n * m.U);
    paint(); if (scene) { follow(); sceneReadouts(m.trace); } else readouts(m.trace); if (level) gauges();
  };
  const noSolver = m => { $('hint').hidden = false; $('hint').textContent = tr('这个浏览器没能启动计算：', 'The solver could not start in this browser: ') + m; };
  if (worker) worker.onerror = e => noSolver(e.message || '');
  let toastT; function toast(s) { $('toast').textContent = s; $('toast').classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('on'), 3600); }

  /* ---------- numbers ---------- */
  let slow = 0;
  function readouts(trace) {
    if (slow++ % 6 === 0) {
      const n = Math.min(trace.length / 2, 160, stats.samples); let a = 0, b = 0;
      for (let k = trace.length / 2 - n; k < trace.length / 2; k++) { a += trace[2 * k]; b += trace[2 * k + 1]; }
      const has = (cargo || inkUsed > 1) && n > 3;
      $('cd').textContent = has && n ? (a / n).toFixed(2) : '–'; $('cl').textContent = has && n ? (b / n).toFixed(2).replace('-0.00', '0.00') : '–';
      $('st').textContent = has && stats.St ? stats.St.toFixed(3) : '–';
    }
    const c = $('trace'), g = c.getContext('2d'), w = c.width, h = c.height, n = trace.length / 2;
    g.clearRect(0, 0, w, h); const inkC = getComputedStyle($('cd')).color; g.strokeStyle = inkC; g.globalAlpha = 0.3; g.lineWidth = dpr; g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke(); g.globalAlpha = 1;
    let top = 1; for (let k = 40; k < 2 * n; k++) top = Math.max(top, Math.min(8, Math.abs(trace[k])));
    g.font = 14 * dpr + 'px Inter,sans-serif'; g.lineWidth = 2 * dpr; g.lineJoin = 'round';
    [[inkC, 0], [dark() ? '#f2a57e' : '#a94e1c', 1]].forEach(([col, q]) => {
      g.strokeStyle = col; g.beginPath();
      for (let k = 0; k < n; k++) g.lineTo(w * k / 499, h / 2 - Math.max(-1.1, Math.min(1.1, trace[2 * k + q] / top)) * h * 0.44);
      g.stroke(); g.fillStyle = col; g.fillText(q ? tr('升力', 'lift') : tr('阻力', 'drag'), 2 * dpr + (q ? 46 * dpr : 0), h - 4 * dpr);
    });
  }

  /* ---------- drawing with the pointer ---------- */
  const boxDist = (x, y, z) => Math.max(z[0] - x, x - z[2], z[1] - y, y - z[3]);
  function confine(p) { // nothing outside the allowed box, nothing taken away from the given body
    const z = zone();
    for (let j = 0, k = 0; j < NY; j++) for (let i = 0; i < NX; i++, k++) {
      if (p[k] < 9) p[k] = Math.max(p[k], boxDist(i + 0.5, j + 0.5, z));
      if (cargo && cargo[k] < p[k]) p[k] = cargo[k];
    }
  }
  function commit(p) { // false when the ink runs out
    confine(p); const a = shapes.area(p) - cargoArea;
    if (level && a > LV[level].budget && a > inkUsed) { toast(tr('墨用完了，擦掉一些再画。', 'Out of ink. Erase something first.')); return false; }
    phi = p; inkUsed = a; send.phi = p.slice(); return true;
  }
  const snapshot = () => { undoStack.push(phi.slice()); if (undoStack.length > 30) undoStack.shift(); $('undo').disabled = false; };
  const cell = e => { const r = over.getBoundingClientRect(); return [(e.clientX - r.left) * dpr / S + X0, (H - (e.clientY - r.top) * dpr) / S + Y0]; };
  function strokeTo(a, b) { const p = phi.slice(); shapes.stroke(p, a[0], a[1], b[0], b[1], +$('width').value, tool === 'rub'); if (!commit(p)) down = false; }
  over.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button) return;
    over.setPointerCapture(e.pointerId); pointer = cell(e); down = true; if (scene) { held = null; $('hint').hidden = true; return; } lastPreset = null; snapshot(); touched = true; $('hint').hidden = true; strokeTo(pointer, pointer); presetUI();
  });
  over.addEventListener('pointermove', e => { if (!e.isPrimary) return; const c = cell(e); if (down && !scene) strokeTo(pointer, c); pointer = c; if (paused) paintOver(); });
  for (const t of ['pointerup', 'pointercancel']) over.addEventListener(t, e => { if (!e.isPrimary) return; if (scene && down && !held) touches.push([...pointer, 0, 0, true], [...pointer, 0, 0, false]); down = false; if (e.pointerType === 'touch' && !scene) pointer = null; });
  // keyboard: arrows move the pen (Shift for big steps), hold Space to draw
  over.addEventListener('keydown', e => {
    const s = e.shiftKey ? 10 : 2, m = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] }[e.key];
    if (!m && e.key !== ' ') return;
    e.preventDefault(); if (!pointer) pointer = [G.open ? 180 : G.nx / 2, G.ny / 2];
    if (e.key === ' ') { if (!down) { down = true; if (scene) { $('hint').hidden = true; return; } lastPreset = null; snapshot(); touched = true; $('hint').hidden = true; strokeTo(pointer, pointer); presetUI(); } return; }
    const to = [Math.max(G.open ? 20 : 4, Math.min(G.open ? 370 : G.nx - 4, pointer[0] + m[0])), Math.max(4, Math.min(G.ny - 4, pointer[1] + m[1]))]; if (down && !scene) strokeTo(pointer, to); pointer = to; if (paused) paintOver();
  });
  over.addEventListener('keyup', e => { if (e.key === ' ') down = false; }); over.addEventListener('blur', () => { down = false; pointer = null; });
  over.addEventListener('pointerleave', () => { if (!down) pointer = null; });

  const PRE = { circle: ['圆', 'Circle', 32], square: ['方块', 'Square', 32], triangle: ['三角', 'Triangle', 40], plate: ['平板', 'Plate', 80], wing: ['机翼', 'Wing', 110] };
  function putPreset(kind, keep) {
    if (!keep) snapshot(); lastPreset = kind; const p = cargo ? cargo.slice() : shapes.empty(), size = PRE[kind][2], long = size > 60;
    shapes.poly(p, shapes.outline(kind, long ? 150 : 125, 96, size, +$('angle').value)); commit(p); touched = true; $('hint').hidden = true; presetUI();
  }
  function presetUI() {
    const lift = level === 'lift'; $('shapeBox').hidden = (!!level && !lift) || !!scene; $('angle').disabled = !lastPreset;
    $('reRow').hidden = !!level || !!scene;
    const f = document.activeElement && document.activeElement.dataset.k;
    $('presets').innerHTML = Object.keys(PRE).map(k => { const s = 26 / PRE[k][2]; return `<button type="button" data-k="${k}"><svg viewBox="-17 -11 34 22" aria-hidden="true"><path d="M${shapes.outline(k, 0, 0, PRE[k][2] * (k === 'circle' || k === 'square' ? 0.72 : 1), k === 'plate' ? 12 : 0).map(([x, y]) => (x * s).toFixed(1) + ' ' + (-y * s).toFixed(1)).join('L')}Z"/></svg>${tr(PRE[k][0], PRE[k][1])}</button>`; }).join('');
    if (f) $('presets').querySelector(`[data-k=${f}]`).focus();
  }
  $('presets').addEventListener('click', e => { const b = e.target.closest('button'); if (b) putPreset(b.dataset.k); });
  $('angle').addEventListener('input', () => { $('angleOut').textContent = $('angle').value + '°'; if (lastPreset) putPreset(lastPreset, true); });
  $('undo').addEventListener('click', () => { const p = undoStack.pop(); if (p) { lastPreset = null; phi = p; commit(p.slice()); presetUI(); } $('undo').disabled = !undoStack.length; });
  $('clear').addEventListener('click', () => { snapshot(); lastPreset = null; commit(cargo ? cargo.slice() : shapes.empty()); presetUI(); });
  const seg = (id, fn) => $(id).addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; for (const x of $(id).children) x.setAttribute('aria-pressed', x === b); fn(b.dataset.v); });
  seg('tool', v => { tool = v; }); seg('view', v => { mode = +v; keyText(); paint(); });
  const toggle = (id, fn) => $(id).addEventListener('click', () => { const on = $(id).getAttribute('aria-pressed') !== 'true'; $(id).setAttribute('aria-pressed', on); fn(on); });
  toggle('streaks', v => { streaks = v; tctx.clearRect(0, 0, W, H); paint(); }); toggle('pause', v => { paused = v; });
  $('re').addEventListener('input', () => { $('reOut').textContent = 'Re ' + $('re').value; send.re = +$('re').value; });
  function keyText() {
    $('key').textContent = [tr('橙色逆时针转，青色顺时针转，越鲜明转得越快。', 'Orange spins anticlockwise, teal clockwise. Stronger colour spins faster.'),
      gl ? tr('从紫到黄，越黄越快，深紫的地方水几乎不动。', 'From purple to yellow: yellow is fast, deep purple barely moves.') : tr('颜色越鲜明，水流越快。', 'Stronger colour means faster flow.'),
      scene === 'heat' ? tr('橙色热，青色冷。', 'Orange is hot, teal is cold.') : tr('橙色压力高，青色压力低。', 'Orange is high pressure, teal is low pressure.')][mode];
  }

  /* ---------- challenges ---------- */
  const INFO = {
    drag: ['给方块减阻', 'Streamline the square', '黄色方块动不了。在它周围画点东西，让整体受到的阻力尽量小。', 'The yellow square stays. Draw around it so the total drag becomes as small as you can make it.', '阻力减少', 'Drag cut by'],
    calm: ['让尾流安静', 'Calm the wake', '圆柱甩出漩涡，自己也被一上一下地推。用很少的墨，让圆柱和你画的东西合起来受到的推力停下来。', 'Vortices leaving the cylinder push it up and down in turn. With very little ink, stop that push on the cylinder and your drawing combined.', '上下推力减少', 'Push cut by'],
    lift: ['造一片翅膀', 'Build a wing', '画一个形状，让升力是阻力的好几倍。升力系数至少要到 1。', 'Draw a shape whose lift is several times its drag. The lift coefficient has to reach at least 1.', '升阻比', 'Lift-to-drag ratio'],
    post: ['送墨过门', 'Deliver the ink', '左边冒出的小点顺水漂。画导流板，把它们送进右边的黄门。', 'Dots drift in from the left. Draw guide vanes that carry them through the yellow gate on the right.', '进门的比例', 'Through the gate']
  };
  const starRow = n => '★★★'.split('').map((s, i) => (i < n ? `<i>${s}</i>` : '☆')).join('');
  function levelBar() {
    const el = $('levelbar'); el.hidden = !level; if (!level) return; const L = LV[level], I = INFO[level], k = lang === 'zh' ? 0 : 1, f = L.unit === 'x' ? v => v.toFixed(1) : v => Math.round(v * 100) + '%';
    const had = document.activeElement && document.activeElement.dataset.l;
    el.innerHTML = `<div class="picks">${Object.keys(INFO).map(n => `<button type="button" data-l="${n}" aria-pressed="${n === level}"><b>${INFO[n][k]}</b><span class="stars" aria-label="${stars[n] || 0}/3">${starRow(stars[n] || 0)}</span></button>`).join('')}</div>
      <div class="task"><div><p class="goal">${I[2 + k]}</p><p class="fine" id="status"></p></div>
      <div class="gauges"><div><span><span>${I[4 + k]}</span><b id="scoreOut"></b></span><div class="bar"><span id="scoreBar"></span>${L.goals.map(g => `<i style="left:${100 * g / L.full}%" title="${f(g)}"></i>`).join('')}</div></div>
      <div><span><span>${tr('用掉的墨', 'Ink used')}</span><b id="inkOut"></b></span><div class="bar"><span class="ink" id="inkBar"></span></div></div></div></div>`;
    if (had) el.querySelector(`[data-l=${had}]`).focus();
  }
  $('levelbar').addEventListener('click', e => { const b = e.target.closest('[data-l]'); if (b) enter(b.dataset.l); });
  let settled = null;
  function gauges() {
    const L = LV[level], sc = LEV.score(level, stats), f = L.unit === 'x' ? v => v.toFixed(2) : v => Math.round(v * 100) + '%';
    $('inkOut').textContent = Math.round(inkUsed) + ' / ' + L.budget; $('inkBar').style.width = Math.min(100, 100 * inkUsed / L.budget) + '%';
    if (!stats.done) { settled = null;
      $('scoreOut').textContent = '…'; $('scoreBar').style.width = 0;
      $('status').textContent = tr('水流稳定后自动测量，已完成 ', 'Measuring once the flow settles: ') + Math.round(stats.progress * 100) + '%'; return;
    }
    $('scoreOut').textContent = f(sc.value); $('scoreBar').style.width = Math.max(0, Math.min(100, 100 * sc.value / L.full)) + '%';
    const nx = L.goals[sc.stars];
    $('status').innerHTML = `<span class="got">${starRow(sc.stars)}</span> ` + (sc.weak ? tr('升力还不到 1，画大一点或斜一点。', 'Lift is below 1. Make it larger or tilt it more.') : nx ? tr('下一颗星要到 ', 'Next star at ') + (L.unit === 'x' ? nx.toFixed(1) : Math.round(nx * 100) + '%') : tr('三颗星全拿到了。', 'All three stars.'));
    if (settled === null) { settled = sc.stars; if (sc.stars > (stars[level] || 0)) { stars[level] = sc.stars; store.set('stars', JSON.stringify(stars)); const s = document.querySelector(`[data-l=${level}] .stars`); s.innerHTML = starRow(sc.stars); s.setAttribute('aria-label', sc.stars + '/3'); } }
  }
  function enter(name) { // null = free lab
    if (scene) { scene = null; draw = null; touches = []; held = null; sceneBar(); $('hint').textContent = (lang === 'zh' ? zh : FLOW_EN).hint; $('view').children[0].click(); }
    $('tool').firstElementChild.click();
    level = name; seq++; undoStack = []; lastPreset = null; stats = null; settled = null; dots = []; $('undo').disabled = true; cargo = null; cargoArea = 0; $('angle').value = 0; $('angleOut').textContent = '0°';
    if (name) { cargo = shapes.empty(); for (const c of LV[name].cargo) shapes.poly(cargo, shapes.outline(...c)); cargoArea = shapes.area(cargo); if (!LV[name].cargo.length) cargo = null; }
    phi = cargo ? cargo.slice() : shapes.empty(); inkUsed = 0; tctx.clearRect(0, 0, W, H);
    send = { load: name }; levelBar(); presetUI(); $('hint').hidden = touched;
    if (!name) { send.re = +$('re').value; lastPreset = 'circle'; putPreset('circle', true); $('hint').hidden = false; touched = false; undoStack = []; }
  }

  /* ---------- scenes: things that move, bend or heat the water ---------- */
  const SC = {
    flags: { name: ['飘动的旗子', 'Flapping flag'], par: { count: 1, gap: 0.4, Re: 200, bend: 0.001, mass: 0.5, post: false }, hint: ['抓住旗子拖一下，或者搅动水', 'Grab the flag and pull it, or stir the water'],
      text: ['旗子的前端钉住，后面随水弯。旗子推水，水也推旗子，两边每一步都一起算。调软一点，或者放一根圆柱在前面。', 'The front of the flag is pinned and the rest bends with the water. The flag pushes the water, the water pushes back, and both are solved together at every step. Make it softer, or put a cylinder in front.'],
      ctl: [['seg', 'count', ['旗子', 'Flags'], [[1, '一面', 'One'], [2, '两面', 'Two']]], ['seg', 'post', ['前面放圆柱', 'Cylinder in front'], [[false, '不放', 'No'], [true, '放', 'Yes']]], ['log', 'bend', ['软硬', 'Stiffness'], 1e-4, 3e-2, v => v.toFixed(v < 0.001 ? 5 : 4)], ['range', 'mass', ['轻重', 'Weight'], 0.1, 2, 0.05, v => v.toFixed(2)], ['range', 'Re', ['雷诺数', 'Reynolds number'], 50, 400, 10, v => v], ['range', 'gap', ['两面间距', 'Gap'], 0.15, 1, 0.05, v => v.toFixed(2)]],
      rows: [['摆幅 / 旗长', 'Swing / length', v => v.toFixed(2)], ['摆动频率 St', 'Beat, St', v => v.toFixed(3)], ['阻力系数', 'Drag coefficient', v => v.toFixed(2)]], line: ['旗尾的上下位置', 'Height of the tail'], meter: ['旗子的运动', 'Motion of the flag'],
      note: ['摆幅是旗尾最高到最低的距离。频率 St 按旗长算，阻力系数是每面旗子的平均值。轻重是旗子的质量和一方水的比值，这方水的边长等于旗长。软硬是弯曲刚度除以水的密度、流速平方和旗长立方。', 'Swing is the distance between the highest and lowest point of the tail. St uses the length of the flag. Drag is the average per flag. Weight is the mass of the flag relative to a square of water with sides as long as the flag. Stiffness is the bending stiffness divided by water density, speed squared and length cubed.'] },
    fish: { name: ['自己游的鱼', 'Swimming fish'], par: { count: 1, pace: 1, nu: 0.0013 }, hint: ['点一下水面，投一粒食物', 'Tap the water to drop food'],
      text: ['鱼只负责摆尾和弯身，走多快是水推出来的，没有给它设定速度。点一下投食，它会弯身转过去吃。', 'The fish only beats its tail and bends its body. How fast it moves is decided by the water; no speed is prescribed. Tap to drop food and it turns towards it.'],
      ctl: [['seg', 'count', ['几条', 'Fish'], [[1, '1', '1'], [2, '2', '2'], [3, '3', '3']]], ['seg', 'nu', ['水有多黏', 'Thickness of the water'], [[0.0013, '清水', 'Thin'], [0.02, '糖浆', 'Syrup'], [0.1, '蜂蜜', 'Honey']]], ['range', 'pace', ['摆尾快慢', 'Tail beat'], 0.5, 1.2, 0.05, v => Math.round(v * 100) + '%']],
      rows: [['每摆一次游几个身长', 'Lengths per beat', v => v.toFixed(2)], ['雷诺数', 'Reynolds number', v => Math.round(v)], ['吃到', 'Eaten', v => v]], line: ['第一条鱼的速度', 'Speed of the first fish'], meter: ['第一条鱼', 'The first fish'],
      note: ['鱼的密度和水一样。没有食物时它摆尾的幅度不到一半。快碰到玻璃或别的鱼时，会有很轻的力把它推开。', 'The fish is as dense as the water. Without food its tail swings less than half as far. A very light push keeps it off the glass and off other fish.'] },
    cells: { name: ['血细胞过窄口', 'Blood cells in a throat'], par: { count: 22, gap: 40, hard: 0 }, hint: ['按住拖动，推着水走', 'Press and drag to push the water'],
      text: ['每个细胞是一圈有弹性的膜，会弯，会被挤长，里面的面积不变。把窄口收紧，看流量掉多少；再让一部分细胞变硬，看它们怎么挤过去。', 'Each cell is an elastic loop that bends and stretches while the area inside stays the same. Tighten the throat and watch the flow drop, then stiffen some of the cells and see how they squeeze through.'],
      ctl: [['range', 'gap', ['窄口宽度', 'Throat width'], 20, 80, 2, v => (v / 24).toFixed(1)], ['range', 'hard', ['变硬的细胞', 'Stiffened cells'], 0, 1, 0.1, v => Math.round(v * 100) + '%'], ['range', 'count', ['细胞个数', 'Number of cells'], 0, 26, 1, v => v]],
      rows: [['已通过', 'Passed', v => v], ['流量', 'Flow rate', v => (100 * v).toFixed(1) + '%'], ['细胞总数', 'Cells', v => v]], line: ['流量', 'Flow rate'], meter: ['通过窄口', 'Through the throat'],
      note: ['窄口宽度以一个细胞的长度为 1。流量以同样压差下没有窄口、没有细胞的直管为 100%。红色是普通细胞，黄色硬 4 倍。', 'Throat width is in cell lengths. Flow is relative to a straight channel without cells at the same pressure drop. Red cells are normal, yellow ones 4 times stiffer.'] },
    heat: { name: ['冷热对流', 'Rising heat'], par: { mode: 'bottom', Ra: 1e6, brush: 'hot' }, hint: ['按住拖动，涂上热或冷', 'Press and drag to paint heat or cold'],
      text: ['热的流体变轻往上走，冷的往下沉。底部加热时会自己分成一个个翻滚的胞。用手指涂热或涂冷，看羽流怎么升怎么撞。', 'Warm fluid becomes lighter and rises, cold fluid sinks. Heated from below, the box sorts itself into rolling cells. Paint heat or cold with your finger and watch the plumes rise and collide.'],
      ctl: [['seg', 'brush', ['手指涂', 'Finger paints'], [['hot', '热', 'Hot'], ['cold', '冷', 'Cold']]], ['seg', 'mode', ['哪里加热', 'Heated from'], [['bottom', '底部', 'Below'], ['side', '左边', 'Left'], ['hand', '只用手', 'Finger only']]], ['log', 'Ra', ['加热强度', 'Heating'], 1e4, 1e7, v => 'Ra ' + v.toExponential(1).replace('e+', 'e')]],
      rows: [['传热倍数 Nu', 'Heat transfer, Nu', v => v.toFixed(2)], ['雷诺数', 'Reynolds number', v => Math.round(v)]], line: ['传热倍数', 'Heat transfer'], meter: ['带走多少热', 'Heat carried'],
      note: ['Nu 是流动带走的热和流体静止时的比值，静止时等于 1。流体按空气算（普朗特数 0.71）。', 'Nu compares the heat carried by the flow with the heat carried if the fluid stood still, where it is 1. The fluid is air (Prandtl number 0.71).'] }
  };
  Object.assign(SC, {
    unmix: { name: ['搅匀了还能倒回去？', 'Can you unstir it?'], par: { Re: 0.05, ink: 'face' }, hint: ['拖动小棒搅一搅，再按“倒着搅回去”', 'Drag the rod to stir, then press “Unstir”'],
      text: ['先把墨水搅乱，再让小棒沿原路一步步退回去。先猜一猜：蜂蜜里的墨会怎样，清水里的呢？', 'Stir the ink into a mess, then let the rod retrace its path step by step. Guess first: what will the ink do in honey, and what in water?'],
      acts: [['stir', '替我搅一圈', 'Stir for me'], ['back', '倒着搅回去', 'Unstir']],
      ctl: [['seg', 'Re', ['液体', 'Liquid'], [[0.05, '蜂蜜', 'Honey'], [2, '糖浆', 'Syrup'], [60, '清水', 'Water']]], ['seg', 'ink', ['图案', 'Picture'], [['face', '笑脸', 'Face'], ['drops', '三滴墨', 'Three drops']]]],
      rows: [['回到原位', 'Back in place', v => Math.round(100 * v) + '%'], ['平均离家', 'Mean distance', v => (100 * v).toFixed(1) + '%'], ['雷诺数', 'Reynolds number', v => v]], line: ['墨点平均离家多远', 'Mean distance of the ink from home'], meter: ['墨回家了吗', 'Did the ink get home?'],
      note: ['离出发点不到 3 格（小棒直径的四分之一）的墨点算回到原位，平均离家以水槽宽度为 100%。雷诺数按小棒的直径和最快速度算。三种液体里小棒走得一样快，只有黏度不同。墨点只随水走，这里没有算分子扩散。', 'A point of ink counts as back in place within 3 cells of its start, a quarter of the rod’s width. Mean distance is relative to the width of the tank. The Reynolds number uses the diameter and top speed of the rod. The rod moves equally fast in all three liquids; only the viscosity differs. The ink is carried by the flow alone, without molecular diffusion.'] },
    ball: { name: ['会转的球', 'Spinning ball'], par: { spin: 1, Re: 100 }, hint: ['在球上划一下，把它拨转', 'Swipe across the ball to spin it'],
      text: ['球转起来，会带着贴身的水一起转。一侧的水被加速，另一侧被拖慢，球就被推向快的那一侧。香蕉球和弧圈球就是这样拐弯的。把转速加到 2.5，再看看后面的漩涡。', 'A spinning ball drags the water next to it around. One side speeds up, the other slows down, and the ball is pushed towards the fast side. That is how a curling free kick bends. Raise the spin to 2.5 and watch the vortices behind it.'],
      ctl: [['range', 'spin', ['转速', 'Spin'], -3, 3, 0.1, v => (v > 0 ? '↻ ' : v < 0 ? '↺ ' : '') + Math.abs(v).toFixed(1)], ['range', 'Re', ['雷诺数', 'Reynolds number'], 40, 200, 10, v => v]],
      rows: [['升力系数', 'Lift coefficient', v => v.toFixed(2)], ['阻力系数', 'Drag coefficient', v => v.toFixed(2)], ['脱涡频率 St', 'Shedding, St', v => v.toFixed(3)]], line: ['升力', 'Lift'], meter: ['水对球的力', 'Force on the ball'],
      note: ['转速是球面速度和来流速度的比值。黄色箭头是水推球的方向和大小。这里算的是二维，所以“球”其实是一根很长的圆柱，数值不能直接用到足球上。', 'Spin is the speed of the surface divided by the speed of the stream. The yellow arrow shows the push of the water. The computation is two-dimensional, so the “ball” is really a long cylinder and the numbers do not carry over to a football.'] }
  });
  const kept = {}; for (const n in SC) kept[n] = { ...SC[n].par };
  const overLabel = () => over.setAttribute('aria-label', scene ? SC[scene].hint[slot()] + tr('。方向键移动，按住空格等于按下手指。', '. Arrow keys move, hold Space to press.') : tr('画图区。方向键移动画笔，按住空格画。', 'Drawing area. Arrow keys move the pen, hold Space to draw.'));
  const slot = () => (lang === 'zh' ? 0 : 1);
  function sceneBar() {
    overLabel();
    const el = $('scenebar'); el.hidden = !scene; $('sceneCtl').hidden = !scene; $('meterNote').textContent = scene ? SC[scene].note[slot()] : lang === 'zh' ? zh.meterNote : FLOW_EN.meterNote;
    for (const i of ['tool', 'widthRow', 'undo', 'clear']) $(i).hidden = !!scene; $('streaks').hidden = scene === 'unmix';
    $('acts').innerHTML = scene && SC[scene].acts ? SC[scene].acts.map(([v, x, y]) => `<button type="button" data-a="${v}">${tr(x, y)}</button>`).join('') : ''; $('acts').hidden = !$('acts').innerHTML; $('again').hidden = !scene;
    const names = scene ? SC[scene].rows : null, T = lang === 'zh' ? zh : FLOW_EN;
    ['drag', 'lift', 'st'].forEach((n, q) => { const dt = document.querySelector(`dt[data-i=${n}]`); dt.parentNode.hidden = !!names && !names[q]; dt.textContent = names ? (names[q] || ['', ''])[slot()] : T[n]; });
    document.querySelector('[data-i=hMeter]').textContent = scene ? SC[scene].meter[slot()] : T.hMeter; document.querySelector('[data-i=vPress]').textContent = scene === 'heat' ? tr('温度', 'Heat') : T.vPress;
    keyText(); if (!scene) return; const f = document.activeElement && document.activeElement.dataset.s, I = SC[scene], k = slot();
    el.innerHTML = `<div class="picks">${Object.keys(SC).map(n => `<button type="button" data-s="${n}" aria-pressed="${n === scene}"><b>${SC[n].name[k]}</b></button>`).join('')}</div><p class="goal">${I.text[k]}</p>`;
    if (f) el.querySelector(`[data-s=${f}]`).focus();
    $('sceneCtl').innerHTML = `<h2>${tr('调一调', 'Adjust')}</h2>` + I.ctl.map(([type, key, label, a, b, c, d]) => {
      if (type === 'seg') return `<div class="pick"><span>${label[k]}</span><div class="seg" role="group" aria-label="${label[k]}">${a.map(([v, x, y], i) => `<button type="button" data-p="${key}" data-o="${i}" aria-pressed="${par[key] === v}">${k ? y : x}</button>`).join('')}</div></div>`;
      const log = type === 'log', show = log ? c : d, v = par[key]; return `<label class="range" data-row="${key}"><span>${label[k]}</span><input type="range" data-p="${key}" min="${log ? 0 : a}" max="${log ? 100 : b}" step="${log ? 1 : c}" value="${log ? 100 * Math.log(v / a) / Math.log(b / a) : v}"><output>${show(v)}</output></label>`;
    }).join(''); gapRow();
  }
  function gapRow() { const g = $('sceneCtl').querySelector('[data-row=gap]'); if (g && scene === 'flags') g.hidden = par.count < 2; }
  function setPar(key, v) { par[key] = v; send.par = { ...par }; gapRow(); }
  $('scenebar').addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (b) enterScene(b.dataset.s); });
  $('sceneCtl').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; for (const x of b.parentNode.children) x.setAttribute('aria-pressed', x === b); setPar(b.dataset.p, SC[scene].ctl.find(c => c[1] === b.dataset.p)[3][+b.dataset.o][0]); });
  $('acts').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; send.act = b.dataset.a; $('hint').hidden = true; if (paused) $('pause').click(); });
  $('sceneCtl').addEventListener('input', e => { const [type, key, , a, b, c, d] = SC[scene].ctl.find(q => q[1] === e.target.dataset.p), x = +e.target.value, v = type === 'log' ? +(a * (b / a) ** (x / 100)).toPrecision(3) : x; e.target.nextElementSibling.textContent = (type === 'log' ? c : d)(v); setPar(key, v); });
  $('again').addEventListener('click', () => { enterScene(scene); });
  function enterScene(name) {
    const same = scene === name; scene = name; level = null; cargo = null; seq++; par = kept[name]; stats = null; dots = []; draw = null; down = false; held = null; pointer = null; touches = []; tctx.clearRect(0, 0, W, H);
    send = { scene: name, par: { ...par } }; if (!same) $('view').children[name === 'heat' ? 2 : 0].click();
    levelBar(); presetUI(); sceneBar(); $('hint').textContent = SC[name].hint[slot()]; $('hint').hidden = false;
    for (const i of ['cd', 'cl', 'st']) $(i).textContent = '–';
  }
  let phase = '';
  function follow() { // what the scene itself has changed: a spun ball, the end of an unstirring
    if (scene === 'ball' && down && stats.spin !== undefined && stats.spin !== par.spin && !send.par) { par.spin = stats.spin; const i = $('sceneCtl').querySelector('[data-p=spin]'); i.value = par.spin; i.nextElementSibling.textContent = SC.ball.ctl[0][6](par.spin); }
    if (scene !== 'unmix') { phase = ''; return; }
    const p = stats.phase; $('acts').querySelectorAll('button').forEach(b => { b.disabled = p === 'back' || (b.dataset.a === 'back' && p !== 'stir'); });
    if (p === 'done' && phase === 'back') { const h = Math.round(100 * stats.rows[0]); toast(h > 80 ? tr(`${h}% 的墨点回到了原位。换成清水再试一次？`, `${h}% of the ink is back in place. Now try it in water?`) : tr(`${h < 1 ? '几乎没有' : '只有 ' + h + '% 的'}墨点回到原位。水有惯性，小棒退回去了，水却没有原路返回。`, `${h < 1 ? 'Hardly any' : 'Only ' + h + '%'} of the ink is back in place. Water has inertia: the rod went back the way it came, the water did not.`)); }
    phase = p;
  }
  let sceneSlow = 0;
  function sceneReadouts(line) {
    const I = SC[scene]; if (sceneSlow++ % 6 === 0) I.rows.forEach((r, q) => { const v = stats.rows[q]; $(['cd', 'cl', 'st'][q]).textContent = v === null || !Number.isFinite(v) ? '–' : r[2](v); });
    const c = $('trace'), g = c.getContext('2d'), w = c.width, h = c.height, col = dark() ? '#f2a57e' : '#a94e1c'; g.clearRect(0, 0, w, h);
    let lo = 1e9, hi = -1e9; for (const v of line) { lo = Math.min(lo, v); hi = Math.max(hi, v); } if (scene === 'ball') { lo = Math.min(0, lo); hi = Math.max(0.5, hi); } else if (scene !== 'flags') lo = Math.min(0, lo); else { const m = Math.max(0.1, hi, -lo); lo = -m; hi = m; }
    g.font = 14 * dpr + 'px Inter,sans-serif'; g.fillStyle = col; g.fillText(line.length ? I.line[slot()] : '', 2 * dpr, h - 3 * dpr); if (line.length < 2 || hi <= lo) return;
    g.strokeStyle = col; g.lineWidth = 2 * dpr; g.lineJoin = 'round'; g.beginPath(); const full = Math.max(line.length, 120); line.forEach((v, q) => g.lineTo(w * q / (full - 1), (h - 24 * dpr) * (1 - (v - lo) / (hi - lo)) + 3 * dpr)); g.stroke();
  }

  /* ---------- accuracy page ---------- */
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const dec = v => (String(v).split('.')[1] || '').length; // decimals of a published value
  const Q = { cd: ['阻力系数', 'Drag coefficient'], cl: ['升力系数', 'Lift coefficient'], La: ['回流区长度', 'Recircu\u00adlation length'], dp: ['前后压差', 'Pressure difference'], cdMax: ['最大阻力系数', 'Largest drag coefficient'], clMax: ['最大升力系数', 'Largest lift coefficient'], St: ['脱涡频率 St', 'Shedding, St'], dp2: ['前后压差', 'Pressure difference'] };
  const k = () => (lang === 'zh' ? 0 : 1);
  function benchTable(rows, cap) {
    const B = FLOW_BENCH;
    return `<table><caption>${cap}</caption><thead><tr><th>${tr('量', 'Quantity')}</th><th>${tr('公开区间', 'Published range')}</th>${B.D.map(d => `<th>${tr('每直径 ' + d + ' 格', d + ' cells per diameter')}</th>`).join('')}</tr></thead><tbody>${rows.map(([n, a, b, v, ok]) => { const m = Math.max(dec(a), dec(b)); return `<tr><td>${Q[n][k()]}</td><td>${a.toFixed(m)}–${b.toFixed(m)}</td>${v.map((x, i) => `<td class="${ok[i] ? 'in' : 'off'}">${x.toFixed(n === "La" ? 6 : Math.max(m, 3))}</td>`).join('')}</tr>`; }).join('')}</tbody></table>`;
  }
  function accuracy() {
    const B = FLOW_BENCH, all = B.steady.concat(B.periodic), fine = all.filter(r => r[4][2]).length, off = Math.max(...all.map(r => (r[3][2] < r[1] ? 1 - r[3][2] / r[1] : r[3][2] > r[2] ? r[3][2] / r[2] - 1 : 0))), cav = Math.max(...[100, 400, 1000].map(r => B.cavity[r].max));
    $('acc').innerHTML = FLOW_ACCURACY(tr, { B, fine, total: all.length, off, cav, table: benchTable });
    plots();
  }
  function plots() {
    const B = FLOW_BENCH, c = $('pCav'), t = $('pTg'); if (!c || !c.clientWidth) return;
    { const w = c.clientWidth, h = c.clientHeight, L = 34, R = 14, T = 30, Bt = 40, X = u => L + (u + 0.45) / 1.45 * (w - L - R), Y = y => h - Bt - y * (h - Bt - T), col = { 100: 'var(--warm)', 400: 'var(--accent)', 1000: 'var(--ink)' };
      c.innerHTML = [0, 0.5, 1].map(y => `<line class="ax" x1="${L}" x2="${w - R}" y1="${Y(y)}" y2="${Y(y)}"/><text class="soft" x="0" y="${Y(y) + 5}">${y}</text>`).join('') + [-0.4, 0, 0.4, 0.8].map(u => `<text class="soft" text-anchor="middle" x="${X(u)}" y="${h - 18}">${u}</text>`).join('') + `<text class="soft" x="${X(0.2)}" y="${h}" text-anchor="middle">${tr('水平速度 / 顶盖速度', 'horizontal speed / lid speed')}</text><text class="soft" x="0" y="14">${tr('高度', 'height')}</text>` +
        [100, 400, 1000].map((r, q) => `<path fill="none" stroke-width="2" stroke="${col[r]}" d="M${B.cavity[r].u.map((u, i) => X(u).toFixed(1) + ' ' + Y(B.cavity[r].y[i]).toFixed(1)).join('L')}"/>` + B.ghia.y.map((y, i) => `<circle r="4" fill="var(--media)" stroke-width="2" stroke="${col[r]}" cx="${X(B.ghia[r][i])}" cy="${Y(y)}"/>`).join('') + `<text x="${w - R}" text-anchor="end" y="${Y(0.5) - 34 + 22 * q}" style="fill:${col[r]};font-weight:700">Re ${r}</text>`).join(''); }
    { const w = t.clientWidth, h = t.clientHeight, L = 58, R = 16, T = 16, Bt = 44, lx = Math.log2, ly = Math.log10, X = n => L + 20 + (lx(n) - 4) / 3 * (w - L - R - 40), Y = e => T + (-1.4 - ly(e)) / 2.4 * (h - T - Bt), g = B.tg;
      t.innerHTML = [0.01, 0.001].map(e => `<line class="ax" x1="${L}" x2="${w - R}" y1="${Y(e)}" y2="${Y(e)}"/><text class="soft" x="0" y="${Y(e) + 5}">${e * 100}%</text>`).join('') + g.map(q => `<text class="soft" text-anchor="middle" x="${X(q[0])}" y="${h - 20}">${q[0]}</text>`).join('') + `<text class="soft" text-anchor="middle" x="${(L + w) / 2}" y="${h - 1}">${tr('每边格数', 'cells per side')}</text><path fill="none" stroke="var(--accent)" stroke-width="2" d="M${g.map(q => X(q[0]) + ' ' + Y(q[1])).join('L')}"/>` +
        g.map((q, i) => `<circle r="5" fill="var(--accent)" cx="${X(q[0])}" cy="${Y(q[1])}"/><text text-anchor="${i === 3 ? 'end' : 'start'}" x="${X(q[0]) + (i === 3 ? -10 : 10)}" y="${Y(q[1]) + (i === 3 ? 14 : -8)}">${(100 * q[1]).toFixed(q[1] < 0.001 ? 3 : 2)}%</text>`).join(''); }
  }
  let bench = null;
  $('acc').addEventListener('click', e => {
    const b = e.target.closest('[data-run]'); if (!b || bench) return;
    const [name, res] = b.dataset.run.split(' '), o = $('liveOut'), t0 = performance.now(), btn = [...document.querySelectorAll('[data-run]')]; btn.forEach(x => { x.disabled = true; });
    o.innerHTML = '<progress max="1" value="0"></progress>'; bench = newWorker(); $('lang').disabled = true;
    const end = () => { bench.terminate(); bench = null; $('lang').disabled = false; document.querySelectorAll('[data-run]').forEach(x => { x.disabled = false; }); };
    bench.onerror = x => { $('liveOut').textContent = x.message || 'error'; end(); };
    bench.onmessage = x => {
      const m = x.data; if (m.t === 'progress') { const p = $('liveOut').querySelector('progress'); if (p) p.value = m.p; return; }
      const rows = name === 'dfg-2d-1' ? FLOW_BENCH.steady : FLOW_BENCH.periodic, map = { dp2: 'dp' };
      $('liveOut').innerHTML = `<table><caption>${tr('这台设备刚算的，用时 ', 'Just computed on this device in ')}${((performance.now() - t0) / 1000).toFixed(1)} ${tr('秒，每直径 ' + res + ' 格', 's, ' + res + ' cells per diameter')}</caption><thead><tr><th>${tr('量', 'Quantity')}</th><th>${tr('公开区间', 'Published range')}</th><th>${tr('结果', 'Result')}</th></tr></thead><tbody>${rows.map(([n, a, c]) => { const v = m.r[map[n] || n], z = Math.max(dec(a), dec(c)); return `<tr><td>${Q[n][k()]}</td><td>${a.toFixed(z)}–${c.toFixed(z)}</td><td class="${v >= a && v <= c ? 'in' : 'off'}">${esc(v.toFixed(n === 'La' ? 6 : Math.abs(v) < 1 ? 4 : 3))}</td></tr>`; }).join('')}</tbody></table>`; end();
    };
    bench.postMessage({ t: 'bench', name, res: +res });
  });

  /* ---------- views and language ---------- */
  let lastScene = 'flags';
  function route() {
    const h = location.hash.slice(1), v = ['lab', 'scenes', 'levels', 'accuracy'].includes(h) ? h : 'lab', was = view; view = v;
    document.querySelectorAll('nav a').forEach(a => (a.hash === '#' + v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
    const acc = v === 'accuracy'; for (const i of ['tank', 'console', 'about']) $(i).hidden = acc; $('acc').hidden = !acc;
    if (acc) { if (bench) plots(); else accuracy(); scrollTo(0, 0); return; }
    $('about').hidden = v !== 'lab'; resize();
    if (v === 'scenes') { if (!scene) enterScene(lastScene); return void (was === 'accuracy' && scrollTo(0, 0)); }
    if (scene) lastScene = scene;
    if (v === 'lab' && (level || scene || !frame)) enter(null); else if (v === 'levels' && (!level || scene)) enter(Object.keys(INFO).find(n => !stars[n]) || 'drag');
    if (was === 'accuracy') scrollTo(0, 0);
  }
  const zh = {}; document.querySelectorAll('[data-i]').forEach(e => { zh[e.dataset.i] = e.innerHTML; });
  function speak() {
    root.lang = lang; const T = lang === 'zh' ? zh : FLOW_EN; document.querySelectorAll('[data-i]').forEach(e => { e.innerHTML = T[e.dataset.i]; });
    $('lang').textContent = lang === 'zh' ? 'English' : '中文'; keyText(); presetUI(); levelBar(); sceneBar(); if (scene) $('hint').textContent = SC[scene].hint[slot()]; if (level && stats) gauges();
    document.title = T.name; $('tank').setAttribute('aria-label', tr('水槽', 'Water tunnel')); $('look').setAttribute('aria-label', tr('切换深色和亮色', 'Switch dark and light'));
    overLabel(); if (workerError) noSolver(workerError); if (view === 'accuracy' && !bench) accuracy();
  }
  $('lang').addEventListener('click', () => { if (bench) return; lang = lang === 'zh' ? 'en' : 'zh'; store.set('lang', lang); speak(); });
  const ro = new ResizeObserver(() => { if (view === 'accuracy') plots(); else resize(); }); ro.observe($('tank')); ro.observe($('acc'));
  function look(v) { root.dataset.look = v; store.set('look', v); tctx.clearRect(0, 0, W, H); if (frame) paint(); }
  $('look').addEventListener('click', () => look(dark() ? 'light' : 'dark'));
  addEventListener('hashchange', route);
  $('undo').disabled = true; if (store.get('look') === 'light') root.dataset.look = 'light'; route(); speak(); requestAnimationFrame(tick);
}
