/* Scenes where the water and something else act on each other: flags, fish, blood cells, heat, stirred ink, a spinning ball.
 * No DOM here; the page runs this in the worker, validation/scenes.js runs it in Node.
 * Every scene: { nx, ny, U, L, set(params), touch(x, y, dx, dy, down), run(steps), stats(), draw() }, some also act(name) for buttons and pace (steps per frame). y grows upwards. */
function createScenes(createFlowSolver, kernel) {
  'use strict';
  const NX = 480; // row length of the picture handed to the page
  let S = null;
  const base = { single: true, kernel, forced: true };
  const box = { left: 'wall', right: 'wall', bottom: 'wall', top: 'wall' };
  /* a finger drags the water along: force on a soft disc, towards the finger's speed */
  function stir(sim, h, r) {
    if (!h) return; const { nx, ny } = sim;
    for (let j = Math.max(0, Math.floor(h.y - r)); j <= Math.min(ny - 1, h.y + r); j++) for (let i = Math.max(0, Math.floor(h.x - r)); i <= Math.min(nx - 1, h.x + r); i++) {
      const q = 1 - ((i + 0.5 - h.x) ** 2 + (j + 0.5 - h.y) ** 2) / (r * r); if (q <= 0) continue;
      const c = sim.id(i, j); if (sim.solid[c]) continue; sim.gx[c] += 0.03 * q * (h.u - sim.ux[c]); sim.gy[c] += 0.03 * q * (h.v - sim.uy[c]);
    }
  }
  const lim = (v, m) => Math.max(-m, Math.min(m, v));

  function flags(par) {
    const nx = 480, ny = 192, L = 64, U = 0.08, X0 = 110, sim = createFlowSolver({ ...base, nx, ny, nu: U * L / par.Re, sponge: 70, spongeNu: 0.12, inlet: () => [U, 0] });
    let F = [], hold = null, tip = [], t0 = 0, fly = [], cd = 0, post = false, hands = null;
    const D = 26, stiff = b => b * U * U * L ** 3;
    function build() {
      const n = par.count, gap = par.gap * L; F = []; tip = []; hold = hands = null;
      for (let q = 0; q < n; q++) F.push(createFlag(sim, { points: L + 1, length: L, x: X0, y: ny / 2 + (q - (n - 1) / 2) * gap, angle: 0.12 + 0.05 * q, M: par.mass * L, K: stiff(par.bend) }));
    }
    const dist = new Float32Array(NX * ny).fill(9);
    function pole() { post = par.post; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) dist[j * NX + i] = post ? Math.hypot(i + 0.5 - X0 + 45, j + 0.5 - ny / 2) - D / 2 : 9; sim.setObstacle(post ? (i, j) => dist[j * NX + i] : null); }
    sim.init(() => [0, U, 0]); if (par.post) pole(); build(); t0 = 0;
    const cross = [];
    function before() {
      sim.gx.fill(0); sim.gy.fill(0);
      if (hold) { const f = F[hold.f], k = hold.k, s = 0.004; f.ex[k] += lim(s * (hold.x - f.x[k]), 0.12) * 1.2; f.ey[k] += lim(s * (hold.y - f.y[k]), 0.12) * 1.2; }
      if (F.length > 1) for (let a = 0; a <= L; a++) for (let b = Math.max(0, a - 12); b <= Math.min(L, a + 12); b++) { // flags do not pass through each other
        const dx = F[1].x[a] - F[0].x[b], dy = F[1].y[a] - F[0].y[b], d = Math.hypot(dx, dy); if (d > 2.5) continue;
        const f = 0.06 * (1 - d / 2.5), e = Math.max(d, 0.1); F[1].ex[a] += f * dx / e; F[1].ey[a] += f * dy / e; F[0].ex[b] -= f * dx / e; F[0].ey[b] -= f * dy / e;
      }
      for (const f of F) f.step(); stir(sim, hands, 12);
    }
    const again = () => { t0 = sim.step; tip = []; cross.length = 0; cd = 0; };
    return {
      nx, ny, U, L, sim, open: true, phi: dist,
      set(p) {
        const n = p.count !== par.count || p.gap !== par.gap; par = p; sim.setViscosity(U * L / p.Re);
        if (p.post !== post) pole(); if (n) build(); else for (const f of F) f.set(p.mass * L, stiff(p.bend)); again();
      },
      touch(x, y, dx, dy, down) {
        if (!down) { hold = hands = null; return; }
        if (!hold && !hands) { let best = 14; F.forEach((f, q) => { for (let k = 8; k <= L; k++) { const d = Math.hypot(f.x[k] - x, f.y[k] - y); if (d < best) { best = d; hold = { f: q, k }; } } }); }
        if (hold) { hold.x = x; hold.y = y; } else hands = { x, y, u: lim(dx, 0.12), v: lim(dy, 0.12) }; again();
      },
      run(steps) {
        for (let q = 0; q < steps; q += 20) {
          sim.run(20, before); if ((sim.step - t0) % 40) continue;
          const f = F[0], y = (f.y[L] - ny / 2) / L; tip.push(sim.step, y); if (tip.length > 1200) tip.splice(0, 2);
          cd += (2 * F.reduce((a, g) => a + g.force[0], 0) / F.length / (U * U * L) - cd) * 0.02;
        }
        return Number.isFinite(F[0].x[L]) && Math.abs(F[0].x[L]) < 1e4;
      },
      stats() { // over the last few beats of the first flag
        const h = tip.slice(-600), n = h.length / 2; if (n < 120) return { rows: [null, null, null], line: line() };
        let lo = 9, hi = -9; for (let k = 0; k < n; k++) { lo = Math.min(lo, h[2 * k + 1]); hi = Math.max(hi, h[2 * k + 1]); }
        const mid = (lo + hi) / 2, up = []; for (let k = 1; k < n; k++) if (h[2 * k - 1] < mid && h[2 * k + 1] >= mid) up.push(h[2 * k]);
        const St = up.length > 2 && hi - lo > 0.04 ? (up.length - 1) * L / ((up[up.length - 1] - up[0]) * U) : null;
        return { rows: [hi - lo, St, cd], line: line() };
      },
      draw() { return { flags: F.map(f => [Array.from(f.x), Array.from(f.y)]), hold: hold ? [F[hold.f].x[hold.k], F[hold.f].y[hold.k]] : null }; }
    };
    function line() { return tip.filter((_, k) => k % 2); }
  }

  function fish(par) {
    const nx = 356, ny = 192, L = 80, T0 = 800, Uref = 0.5 * L / T0, sim = createFlowSolver({ ...base, nx, ny, nu: par.nu, bc: box });
    sim.init(() => [0, 0, 0]);
    let food = [], school = [], eaten = 0, speed = 0, line = [], ph = 0, beat = T0;
    // the eel-like body of Kern & Koumoutsakos (2006), the same one that is checked on the accuracy page
    const width = s => (s < 0.04 ? Math.sqrt(Math.max(0, 0.08 * s - s * s)) : s < 0.95 ? 0.04 - 0.03 * (s - 0.04) / 0.91 : 0.01 * (1 - s) / 0.05);
    function add(q) {
      const f = { q, turn: 0, amp: 0, phase: q * 2.1, want: 0, wander: q * 0.2 + Math.PI, t: 0 };
      // travelling wave, growing towards the tail (0.125 body lengths there), plus an even bend for steering
      f.body = createSwimmer(sim, { length: L, x: 240 - 60 * q, y: 96 + (q === 1 ? 50 : q === 2 ? -50 : 0), phi: q * 0.2, segments: 30, width, angle: s => {
        const k = 2 * Math.PI, da = 0.125 / 1.03125, a = da * (s + 0.03125);
        return Math.asin(lim(f.amp * (da * Math.sin(k * s - f.phase) + a * k * Math.cos(k * s - f.phase)), 0.95)) + f.turn * (s - 0.3) * 1.5;
      } });
      return f;
    }
    const count = () => { while (school.length > par.count) school.pop(); while (school.length < par.count) school.push(add(school.length)); }; count();
    const ang = a => Math.atan2(Math.sin(a), Math.cos(a));
    function before() {
      sim.gx.fill(0); sim.gy.fill(0);
      beat += (T0 / par.pace - beat) * 0.002;
      for (const f of school) {
        const b = f.body, hx = b.X[0], hy = b.Y[0], head = b.p.phi + Math.PI; let go = null, far = 1e9;
        for (const e of food) { const d = Math.hypot(e[0] - hx, e[1] - hy); if (d < far) { far = d; go = e; } }
        let want, effort;
        if (go) { want = Math.atan2(go[1] - hy, go[0] - hx); effort = 1; if (far < 9) { food.splice(food.indexOf(go), 1); eaten++; } }
        else { f.wander += 0.00025 * Math.sin(sim.step / 2300 + 2 * f.q); want = f.wander; effort = 0.45; const m = 62; if (hx < m || hx > nx - m || hy < 46 || hy > ny - 46) { want = Math.atan2(ny / 2 - hy, nx / 2 - hx); f.wander = want; } }
        const err = ang(want - head); f.turn += (lim(-1.4 * err, 1.5) - f.turn) * 0.004; f.amp += (effort - f.amp) * 0.002; f.phase += 2 * Math.PI / beat;
        // soft bumpers: away from the glass and from the other fish, as a tiny change of the whole body's speed
        let px = 0, py = 0; for (const k of [0, 8, 15, 22, 30]) {
          const x = b.X[k], y = b.Y[k], w = 9; if (x < w) px += w - x; if (x > nx - w) px -= x - nx + w; if (y < w) py += w - y; if (y > ny - w) py -= y - ny + w;
          for (const g of school) if (g !== f) for (const l of [0, 8, 15, 22, 30]) { const dx = x - g.body.X[l], dy = y - g.body.Y[l], d = Math.hypot(dx, dy); if (d < 13) { px += 0.5 * (13 - d) * dx / (d + 0.1); py += 0.5 * (13 - d) * dy / (d + 0.1); } }
        }
        b.push[0] = lim(2e-4 * px, 0.002); b.push[1] = lim(2e-4 * py, 0.002); b.step();
      }
      for (const e of food) { e[0] += sim.sample(sim.ux, e[0], e[1]); e[1] += sim.sample(sim.uy, e[0], e[1]); e[0] = Math.max(6, Math.min(nx - 6, e[0])); e[1] = Math.max(6, Math.min(ny - 6, e[1])); }
    }
    let last = null;
    return {
      nx, ny, U: Uref * 1.6, L: L * 0.5, sim,
      set(p) { par = p; sim.setViscosity(p.nu); count(); },
      touch(x, y, dx, dy, down) { if (!down) { last = null; return; } if (last && Math.hypot(x - last[0], y - last[1]) < 22) return; last = [x, y]; if (food.length < 24) food.push([Math.max(8, Math.min(nx - 8, x)), Math.max(8, Math.min(ny - 8, y))]); },
      run(steps) {
        for (let q = 0; q < steps; q += 20) {
          sim.run(20, before); const v = school[0].body.v; speed += (Math.hypot(v[0], v[1]) - speed) * 0.02;
          if (sim.step % 100 === 0) { line.push(Math.hypot(v[0], v[1]) * T0 / L); if (line.length > 300) line.shift(); }
        }
        return Number.isFinite(school[0].body.p.x);
      },
      stats() { return { rows: [speed * beat / L, speed * L / sim.nu, eaten], line }; },
      draw() { return { fish: school.map(f => f.body.outline().map(l => l.map(v => +v.toFixed(2)))), food: food.map(e => [e[0], e[1]]) }; }
    };
  }

  function cells(par) {
    const nx = 268, ny = 144, R = 12, nu = 1 / 6, g = 2.2e-5, xc = 134, half = ny / 2, sim = createFlowSolver({ ...base, nx, ny, nu, bc: { left: 'periodic', right: 'periodic', bottom: 'wall', top: 'wall' }, oddRate: 1 / (3 / 16 / 0.5 + 0.5) });
    let C, passed = 0, was, flow = 0, line = [], hands = null, gap = 0;
    const open = x => { const z = Math.max(0, 1 - Math.abs(x - xc) / 62), s = z * z * (3 - 2 * z); return half - 3 - (half - 3 - gap / 2) * s; }; // half opening of the channel
    const phi = (x, y) => { const o = open(x), sl = (open(x + 1) - open(x - 1)) / 2; return (o - Math.abs(y - half)) / Math.sqrt(1 + sl * sl); };
    const dist = new Float32Array(NX * ny);
    const wall = (x, y) => { x = ((x % nx) + nx) % nx; const s = y > half ? -1 : 1, sl = (open(x + 1) - open(x - 1)) / 2, q = Math.sqrt(1 + sl * sl); return [phi(x, y), sl / q, s / q]; };
    function build() {
      gap = par.gap; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) dist[j * NX + i] = phi(i + 0.5, j + 0.5); sim.setObstacle((i, j) => dist[j * NX + i]); sim.init(() => [0, 0, 0]);
      const at = []; let k = 0; // staggered rows where they fit
      for (let c = 0; c < 9; c++) for (let r = 0; r < 5; r++) { const x = 14 + c * 29.8, y = half + (r - 2) * 25 + (c % 2 ? 6 : -6); const o = Math.min(open(x - 12), open(x + 12), open(x)); if (Math.abs(y - half) < o - 14 && at.length < par.count) at.push([x, y, 1.2 + 0.7 * Math.sin(7.3 * k++)]); }
      C = createCells(sim, { points: 46, radius: R, at, ks: 0.03, kb: 0.05, ka: 0.03, kr: 0.05, wall }); was = at.map((_, q) => C.centre(q)[0]); passed = 0; line = []; stiffen();
    }
    function stiffen() { const n = Math.round(par.hard * C.m); for (let q = 0; q < C.m; q++) C.hard[q] = (q * 7) % C.m < n ? 4 : 1; }
    const clear = g * (2 * (half - 3)) ** 3 / (12 * nu); // flow rate of the same channel, straight and without cells
    const before = () => { sim.gx.fill(g); sim.gy.fill(0); C.step(); stir(sim, hands, 12); };
    build();
    return {
      nx, ny, U: 0.03, L: 24, sim, phi: dist, wall: true,
      set(p) { const re = p.gap !== par.gap || p.count !== par.count; par = p; if (re) build(); else stiffen(); },
      touch(x, y, dx, dy, down) { hands = down ? { x, y, u: lim(dx, 0.08), v: lim(dy, 0.08) } : null; },
      run(steps) {
        for (let s = 0; s < steps; s++) { sim.run(1, before); C.move(); }
        let q = 0; for (let j = 0; j < ny; j++) q += sim.ux[sim.id(4, j)]; flow += (q / clear - flow) * 0.02 * steps / 20;
        for (let k = 0; k < C.m; k++) { const x = C.centre(k)[0]; const a = Math.floor((was[k] - xc) / nx), b = Math.floor((x - xc) / nx); if (b > a) passed += b - a; was[k] = x; }
        line.push(q / clear); if (line.length > 400) line.shift(); return Number.isFinite(q) && (!C.N || Number.isFinite(C.x[0]));
      },
      stats() { let worst = 0; for (let q = 0; q < C.m; q++) worst = Math.max(worst, Math.abs(C.area(q) / C.A0 - 1)); return { rows: [passed, flow, C.m], worst, line }; },
      draw() { const o = []; for (let q = 0; q < C.m; q++) { const sh = -nx * Math.floor(C.centre(q)[0] / nx), p = []; for (let k = q * C.n; k < (q + 1) * C.n; k++) p.push(+(C.x[k] + sh).toFixed(2), +C.y[k].toFixed(2)); o.push([p, C.hard[q] > 1 ? 1 : 0]); } return { cells: o, wrap: nx }; }
    };
  }

  function heat(par) {
    const nx = 240, ny = 128, V = 0.08, Pr = 0.71, sim = createFlowSolver({ ...base, nx, ny, nu: 0.02, heat: true, bc: box });
    let kap, hands = null, nus = 0, line = [], mode = null, t0 = 0;
    const gb = V * V / ny; // full temperature difference = 1
    function apply() {
      const H = ny, nu = V * H * Math.sqrt(Pr / par.Ra); kap = nu / Pr; sim.setViscosity(nu);
      const w = { bottom: { bottom: 0.5, top: -0.5, left: null, right: null }, side: { left: 0.5, right: -0.5, bottom: null, top: null }, hand: { bottom: null, top: null, left: null, right: null } }[par.mode];
      sim.setHeat(kap, w);
      if (mode !== par.mode) { mode = par.mode; sim.init(() => [0, 0, 0]); const r = (x, y) => 0.15 * Math.sin(0.23 * x + 1.7 * Math.sin(0.12 * y)) + 0.15 * Math.sin(0.101 * x + 2); // uneven start, so the rolls form soon
        sim.initHeat((x, y) => (mode === 'bottom' ? 0 : mode === 'side' ? 0.5 - x / nx : 0) + r(x, y)); }
      t0 = sim.step; nus = 0; line = [];
    }
    function before() {
      const G = sim.gy, T = sim.temp, n = G.length, b = gb; for (let c = 0; c < n; c++) G[c] = b * T[c];
      if (hands) { const r = 9, h = hands; for (let j = Math.max(0, Math.floor(h.y - r)); j <= Math.min(ny - 1, h.y + r); j++) for (let i = Math.max(0, Math.floor(h.x - r)); i <= Math.min(nx - 1, h.x + r); i++) { const q = 1 - ((i + 0.5 - h.x) ** 2 + (j + 0.5 - h.y) ** 2) / (r * r), c = sim.id(i, j); if (q > 0) sim.addHeat(c, 0.03 * q * ((par.brush === 'cold' ? -0.8 : 0.8) - sim.temp[c])); } }
    }
    apply();
    return {
      nx, ny, U: V, L: 40, sim, heat: true,
      set(p) { const same = p.Ra === par.Ra && p.mode === par.mode; par = p; if (!same) apply(); },
      touch(x, y, dx, dy, down) { hands = down ? { x, y } : null; },
      run(steps) {
        for (let s = 0; s < steps; s += 20) {
          sim.run(20, before); const q = mode === 'bottom' ? 0.5 * (sim.heatIn.bottom - sim.heatIn.top) * ny / (kap * nx) : mode === 'side' ? 0.5 * (sim.heatIn.left - sim.heatIn.right) * nx / (kap * ny) : 0;
          nus += (q - nus) * Math.max(0.004, 1 / (1 + (sim.step - t0) / 20)); if (sim.step % 100 === 0) { line.push(q); if (line.length > 300) line.shift(); }
        }
        return Number.isFinite(sim.temp[sim.id(9, 9)]);
      },
      stats() { let m = 0; for (let j = 0; j < ny; j += 2) for (let i = 0; i < nx; i += 2) { const c = sim.id(i, j); m = Math.max(m, sim.ux[c] ** 2 + sim.uy[c] ** 2); } return { rows: [mode === 'hand' || sim.step - t0 < 5000 ? null : nus, Math.sqrt(m) * ny / sim.nu, null], line: mode === 'hand' ? [] : line }; },
      draw() { return {}; }
    };
  }

  /* Ink stirred by a rod, then the rod retraces its path. The ink is a cloud of points carried by the water, so it never blurs by itself. */
  function unmix(par) {
    const nx = 180, ny = 96, R = 6, V = 0.006, C = 20, LONG = 12000, HOME = 3, nu = () => V * 2 * R / par.Re, sim = createFlowSolver({ ...base, nx, ny, nu: nu(), bc: box });
    const rod = { x: 30, y: 48, u: 0, v: 0 }, KEEP = R + 3;
    let ink = [], X, Y, X0, Y0, n = 0, path = [], plan = [], goal = null, phase = 'ready', left = 0, home = 1, far = 0, line = [], print = '';
    function draw0() { // starting picture, as points on a slightly shaken grid
      ink = []; const put = (x, y, c) => ink.push([x, y, c]), h = 0.72;
      const shake = k => { const z = Math.sin(12.9898 * k) * 43758.5453; return 0.7 * h * (z - Math.floor(z) - 0.5); };
      let k = 0; for (let y = 8; y < ny - 8; y += h) for (let x = 44; x < nx - 8; x += h, k++) {
        const a = x + shake(k), b = y + shake(k * 7 + 3), c = par.ink === 'face' ? face(a - 104, b - 48) : drops(a, b); if (c >= 0) put(a, b, c);
      }
      n = ink.length; X = Float64Array.from(ink, p => p[0]); Y = Float64Array.from(ink, p => p[1]); X0 = X.slice(); Y0 = Y.slice();
    }
    function face(x, y) { // 0 face, 1 eyes and mouth
      const r = Math.hypot(x, y); if (r > 31) return -1;
      if (Math.hypot((Math.abs(x) - 11) / 4, (y - 9) / 6) < 1) return 1;
      return y < -3 && r > 15 && r < 20.5 ? 1 : 0;
    }
    const drops = (x, y) => [[74, 30], [104, 64], [134, 30]].findIndex(([a, b]) => Math.hypot(x - a, y - b) < 17);
    function fresh() { sim.setViscosity(nu()); sim.init(() => [0, 0, 0]); Object.assign(rod, { x: 30, y: 48, u: 0, v: 0 }); path = []; plan = []; goal = null; phase = 'ready'; left = 0; line = []; draw0(); measure(); print = par.Re + par.ink; }
    function measure() { let a = 0, d = 0; for (let k = 0; k < n; k++) { const q = Math.hypot(X[k] - X0[k], Y[k] - Y0[k]); d += q; if (q < HOME) a++; } home = a / n; far = d / n / nx; }
    /* The rod: a round patch of water that is held at the rod's speed. Adding twice the difference makes the mid-step velocity exact. */
    function before() {
      sim.gx.fill(0); sim.gy.fill(0);
      for (let j = Math.floor(rod.y - R - 1); j <= rod.y + R + 1; j++) for (let i = Math.floor(rod.x - R - 1); i <= rod.x + R + 1; i++) {
        const w = Math.min(1, R + 0.5 - Math.hypot(i + 0.5 - rod.x, j + 0.5 - rod.y)); if (w <= 0) continue;
        const c = sim.id(i, j), P = sim.peek(c), g = w * (1 + Math.min(1, 3 * sim.nu)); sim.gx[c] = g * (rod.u - P[1]); sim.gy[c] = g * (rod.v - P[2]);
      }
      rod.x += rod.u; rod.y += rod.v;
    }
    function steer() { // choose the rod's speed for the next chunk of steps
      if (phase === 'back') {
        if (path.length) { const [u, v] = path.pop(); rod.u = -u; rod.v = -v; } else { rod.u = rod.v = 0; if (left-- <= 0) phase = 'done'; }
        return;
      }
      if (plan.length && !goal) { const p = plan[0]; if (Math.hypot(p[0] - rod.x, p[1] - rod.y) < V * C) plan.shift(); }
      const to = goal || plan[0]; let u = 0, v = 0;
      if (to && path.length < LONG) { const dx = to[0] - rod.x, dy = to[1] - rod.y, d = Math.hypot(dx, dy), s = Math.min(V, d / C); if (d > 0.05) { u = s * dx / d; v = s * dy / d; } }
      rod.u += 0.4 * (u - rod.u); rod.v += 0.4 * (v - rod.v); if (Math.abs(rod.u) + Math.abs(rod.v) < 1e-5) rod.u = rod.v = 0;
      const ex = rod.x + C * rod.u, ey = rod.y + C * rod.v; if (ex < KEEP || ex > nx - KEEP) rod.u = 0; if (ey < KEEP || ey > ny - KEEP) rod.v = 0;
      if (rod.u || rod.v) { path.push([rod.u, rod.v]); phase = 'stir'; }
    }
    function carry(h) { // midpoint rule, with the flow half way through the chunk
      for (let k = 0; k < n; k++) {
        const a = X[k] + 0.5 * h * sim.sample(sim.ux, X[k], Y[k]), b = Y[k] + 0.5 * h * sim.sample(sim.uy, X[k], Y[k]);
        X[k] = Math.max(0.5, Math.min(nx - 0.5, X[k] + h * sim.sample(sim.ux, a, b))); Y[k] = Math.max(0.5, Math.min(ny - 0.5, Y[k] + h * sim.sample(sim.uy, a, b)));
      }
    }
    fresh();
    return {
      nx, ny, U: V, L: 2 * R, sim, pace: 12,
      set(p) { par = p; if (par.Re + par.ink !== print) fresh(); },
      touch(x, y, dx, dy, down) { if (phase === 'back') return; if (down) { plan = []; goal = [Math.max(KEEP + 1, Math.min(nx - KEEP - 1, x)), Math.max(KEEP + 1, Math.min(ny - KEEP - 1, y))]; } else goal = null; },
      act(what) {
        if (phase === 'back') return;
        if (what === 'stir') { plan = []; for (let k = 0; k <= 60; k++) { const t = 2 * Math.PI * k / 60; plan.push([104 - 40 * Math.cos(t), 48 + 27 * Math.sin(2 * t + 0.5)]); } goal = null; }
        if (what === 'back' && path.length) { phase = 'back'; goal = null; plan = []; left = 60; }
      },
      run(steps) {
        for (let q = 0; q < steps; q += C) {
          steer(); sim.run(C / 2, before); carry(C); sim.run(C / 2, before);
          if (sim.step % 200 === 0 && phase !== 'ready' && phase !== 'done') { measure(); line.push(far); if (line.length > 600) line = line.filter((_, k) => k % 2); }
        }
        return Number.isFinite(X[0]) && Number.isFinite(sim.ux[sim.id(9, 9)]);
      },
      stats() { return { rows: [home, far, par.Re], line, phase, full: path.length >= LONG }; },
      draw() { const xy = new Float32Array(2 * n), c = new Uint8Array(n); for (let k = 0; k < n; k++) { xy[2 * k] = X[k]; xy[2 * k + 1] = Y[k]; c[k] = ink[k][2]; } return { ink: xy, kind: c, face: par.ink === 'face', rod: [rod.x, rod.y, R] }; }
    };
  }

  /* A cylinder whose surface turns: the spinning ball, in two dimensions. Positive spin is clockwise and lifts. */
  function ball(par) {
    const nx = 480, ny = 192, D = 24, U = 0.05, X = 120, Y = ny / 2, sim = createFlowSolver({ ...base, forced: false, nx, ny, nu: U * D / par.Re, sponge: 70, spongeNu: 0.12, inlet: (y, t) => { const z = (t - t0) * U / D / 15; return [U, z < 1 ? 0.07 * U * Math.sin(2 * Math.PI * z) * Math.sin(Math.PI * z) : 0]; } });
    let t0 = 0, spin = 0, turn = 0, F = [0, 0], hist = [], hold = false;
    const dist = new Float32Array(NX * ny).fill(9);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) dist[j * NX + i] = Math.hypot(i + 0.5 - X, j + 0.5 - Y) - D / 2;
    sim.setObstacle((i, j) => dist[j * NX + i]); sim.init(() => [0, U, 0]);
    return {
      nx, ny, U, L: D, sim, open: true, phi: dist,
      set(p) { const calm = p.Re === par.Re && p.spin === par.spin; par = p; sim.setViscosity(U * D / p.Re); if (!calm) { hist = []; t0 = sim.step; } },
      touch(x, y, dx, dy, down) { // a swipe across the ball turns it like a wheel under the finger
        const rx = x - X, ry = y - Y, r2 = rx * rx + ry * ry; if (!down) { hold = false; return; }
        if (r2 < 34 * 34) hold = true; if (!hold || r2 < 9 || (!dx && !dy)) return;
        const want = lim(-(rx * dy - ry * dx) / Math.sqrt(r2) / U * 1.2, 3); par = { ...par, spin: +(par.spin + 0.2 * (want - par.spin)).toFixed(2) }; hist = [];
      },
      run(steps) {
        for (let q = 0; q < steps; q += 20) {
          spin += (par.spin - spin) * 0.03; sim.setSpin(X, Y, -spin * U / (D / 2)); sim.run(20); turn -= 20 * spin * U / (D / 2);
          const [a, b] = sim.force, n = 2 / (U * U * D); F = [a * n, b * n]; if (!(Math.abs(F[0]) < 1e4)) return false;
          if (sim.step % 60 === 0) { hist.push(F[0], F[1]); if (hist.length > 1800) hist.splice(0, 2); }
        }
        return true;
      },
      stats() { // over the last 30 D/U, leaving out the first 12 after a change
        const h = hist.slice(Math.max(192, hist.length - 480)), n = h.length / 2; let cd = null, cl = null, St = null, swing = 0;
        if (n > 60) {
          cd = cl = 0; for (let k = 0; k < n; k++) { cd += h[2 * k] / n; cl += h[2 * k + 1] / n; }
          const up = []; let lo = 99, hi = -99; for (let k = 0; k < n; k++) { lo = Math.min(lo, h[2 * k + 1]); hi = Math.max(hi, h[2 * k + 1]); } swing = (hi - lo) / 2;
          for (let k = 1; k < n; k++) if (h[2 * k - 1] < cl && h[2 * k + 1] >= cl) up.push(k); if (up.length > 2 && swing > 0.04) St = (up.length - 1) * D / ((up[up.length - 1] - up[0]) * 60 * U);
        }
        return { rows: [cl, cd, St], swing, line: hist.slice(-1200).filter((_, k) => k % 2), spin: par.spin };
      },
      draw() { return { ball: [X, Y, D / 2, turn], force: F }; }
    };
  }

  const MAKE = { flags, fish, cells, heat, unmix, ball };
  function pack(out, uv) { // same layout as the tunnel; temperature takes the place of pressure
    const { sim, nx, ny, U, L, phi } = S, { ux, uy, rho, sx, temp } = sim, o = L / (2 * U);
    for (let j = 0; j < ny; j++) for (let i = 0, k = j * NX, c = sim.id(0, j); i < nx; i++, k++, c++) {
      const l = i ? c - 1 : c, r = i < nx - 1 ? c + 1 : c, b = j ? c - sx : c, a = j < ny - 1 ? c + sx : c;
      out[4 * k] = (uy[r] - uy[l] - ux[a] + ux[b]) * o; out[4 * k + 1] = Math.hypot(ux[c], uy[c]) / U;
      out[4 * k + 2] = temp ? temp[c] * 3.4 : rho[c] / 3 / (0.5 * U * U); out[4 * k + 3] = phi ? phi[k] : 9; uv[2 * k] = ux[c] / U; uv[2 * k + 1] = uy[c] / U;
    }
  }
  return { load(name, par) { S = MAKE[name](par); return S; }, get now() { return S; }, pack };
}
if (typeof module !== 'undefined') { module.exports = createScenes; Object.assign(globalThis, require('./bodies.js')); }
