/* Benchmark cases. Used by validation/run.js (Node) and by the "run it here" buttons on the page.
 * makeCase(name, res, createFlowSolver, kernel, single) -> { advance(steps) -> progress 0..1, result() } */
function makeCase(name, res, create, kernel, single) {
  'use strict';
  const base = { kernel, single: !!single };
  if (name === 'taylor-green') {
    const N = res, U = 0.8 / N, nu = 0.02, k = 2 * Math.PI / N;
    const s = create({ ...base, nx: N, ny: N, nu, bc: { left: 'periodic', right: 'periodic', bottom: 'periodic', top: 'periodic' } });
    s.init((x, y) => [-0.75 * U * U * (Math.cos(2 * k * x) + Math.cos(2 * k * y)), -U * Math.cos(k * x) * Math.sin(k * y), U * Math.sin(k * x) * Math.cos(k * y)]);
    const T = Math.round(Math.log(2) / (2 * nu * k * k)); // time for the vortex to lose half its speed
    return {
      s, advance(m) { s.run(Math.min(m, T - s.step)); return s.step / T; },
      result() {
        const d = Math.exp(-2 * nu * k * k * s.step); let e = 0, m = 0;
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
          const x = i + 0.5, y = j + 0.5, a = -U * d * Math.cos(k * x) * Math.sin(k * y), b = U * d * Math.sin(k * x) * Math.cos(k * y), c = s.id(i, j);
          e += (s.ux[c] - a) ** 2 + (s.uy[c] - b) ** 2; m += a * a + b * b;
        }
        return { N, steps: T, error: Math.sqrt(e / m) };
      }
    };
  }
  if (name.startsWith('cavity')) {
    const Re = +name.split('-')[1], N = res, U = 0.1, nu = U * N / Re;
    const s = create({ ...base, nx: N, ny: N, nu, bc: { left: 'wall', right: 'wall', bottom: 'wall', top: 'wall' }, wallU: { top: U } });
    const chunk = Math.round(N / U); let last = null, change = 1, done = false;
    const line = () => Array.from({ length: N }, (_, j) => { const c = s.id(N / 2, j); return 0.5 * (s.ux[c] + s.ux[c - 1]) / U; });
    return {
      s, advance(m) {
        for (let q = 0; q < m && !done; q += chunk) {
          s.run(chunk); const now = line();
          if (last) change = Math.max(...now.map((v, j) => Math.abs(v - last[j])));
          last = now; done = change < (single ? 5e-6 : 1e-7) || s.step > 400 * chunk;
        }
        return done ? 1 : Math.max(0.02, Math.min(0.98, -Math.log10(change) / (single ? 5.3 : 7)));
      },
      result() { return { Re, N, steps: s.step, change, y: last.map((_, j) => (j + 0.5) / N), u: last }; }
    };
  }
  // Differentially heated square cavity, Pr 0.71: hot left wall, cold right wall, insulated floor and ceiling
  if (name.startsWith('heat')) {
    const Ra = +name.split('-')[1], N = res, Pr = 0.71, V = 0.1, nu = V * N * Math.sqrt(Pr / Ra), kap = nu / Pr, gb = V * V / N;
    const s = create({ ...base, nx: N, ny: N, nu, forced: true, heat: true, oddRate: 1 / (3 / 16 / (3 * nu) + 0.5), bc: { left: 'wall', right: 'wall', bottom: 'wall', top: 'wall' } });
    s.setHeat(kap, { left: 0.5, right: -0.5, bottom: null, top: null }); s.initHeat(x => 0.5 - x / N);
    const buoy = () => { for (let c = 0; c < s.gy.length; c++) s.gy[c] = gb * s.temp[c]; };
    const chunk = Math.round(N / V), nuss = () => s.heatIn.left / kap; let last = 0, change = 1, done = false, calm = 0;
    // largest value on a mid-line, from the parabola through the three highest cells
    const peak = f => { let q = 1; for (let j = 1; j < N - 1; j++) if (f(j) > f(q)) q = j; const a = f(q - 1), b = f(q), d = f(q + 1), z = 0.5 * (a - d) / (a - 2 * b + d); return [(b - 0.25 * (a - d) * z) * N / kap, (q + 0.5 + z) / N]; };
    return {
      s, advance(m) {
        for (let q = 0; q < m && !done; q += chunk) { s.run(chunk, buoy); const v = nuss(); change = Math.abs(v - last) / Math.abs(v); last = v; calm = change < (single ? 2e-5 : 1e-7) ? calm + 1 : 0; done = calm > 4 || s.step > 600 * chunk; }
        return done ? 1 : Math.max(0.02, Math.min(0.98, -Math.log10(change) / (single ? 5 : 7.2)));
      },
      result() {
        const mid = (f, a, b) => 0.5 * (f[a] + f[b]), u = peak(j => mid(s.ux, s.id(N / 2, j), s.id(N / 2 - 1, j))), v = peak(i => mid(s.uy, s.id(i, N / 2), s.id(i, N / 2 - 1)));
        return { Ra, N, steps: s.step, change, nu: nuss(), nuCold: -s.heatIn.right / kap, umax: u[0], yu: u[1], vmax: v[0], xv: v[1] };
      }
    };
  }
  // Flag held at its front end; res = cells per flag length. 'flag-heavy' and 'flag-light' as in Goza & Colonius, Tables 2 and 1
  if (name.startsWith('flag')) {
    const heavy = name === 'flag-heavy', L = res, V = heavy ? 0.05 : 0.08, Re = heavy ? 200 : 1000, m = heavy ? 1.5 : 0.075, kb = heavy ? 0.0015 : 0.0001, gr = heavy ? 1 / 1.96 : 0;
    const s = create({ ...base, nx: (heavy ? 8 : 10) * L, ny: (heavy ? 8 : 9) * L, nu: V * L / Re, forced: true, sponge: L, spongeNu: 0.05, inlet: () => [V, 0] });
    s.init(() => [0, V, 0]);
    const f = createFlag(s, { points: L + 1, length: L, x: (heavy ? 2 : 3) * L, y: s.ny / 2, angle: (heavy ? 18 : 1) * Math.PI / 180, M: m * L, K: kb * V * V * L ** 3, g: [gr * V * V / L, 0] });
    const T = (heavy ? 40 : 24) * L / V, hist = [], before = () => { s.gx.fill(0); s.gy.fill(0); f.step(); };
    return {
      s, flag: f, hist, advance(q) { for (let a = 0; a < q && s.step < T; a += 10) { s.run(10, before); hist.push([s.step * V / L, (f.y[L] - s.ny / 2) / L, f.force[0] * 2 / (V * V * L)]); } return s.step / T; },
      result() {
        const h = hist.slice(Math.floor(hist.length * 0.6)), mean = h.reduce((a, r) => a + r[1], 0) / h.length, up = [];
        for (let q = 1; q < h.length; q++) if (h[q - 1][1] < mean && h[q][1] >= mean) up.push(h[q - 1][0] + (h[q][0] - h[q - 1][0]) * (mean - h[q - 1][1]) / (h[q][1] - h[q - 1][1]));
        const w = h.filter(r => r[0] >= up[0] && r[0] <= up[up.length - 1]);
        let len = 0; for (let k = 0; k < L; k++) len += Math.hypot(f.x[k + 1] - f.x[k], f.y[k + 1] - f.y[k]);
        return { L, nx: s.nx, ny: s.ny, V, front: f.x[0] / L, steps: s.step, amp: (Math.max(...w.map(r => r[1])) - Math.min(...w.map(r => r[1]))) / 2, St: (up.length - 1) / (up[up.length - 1] - up[0]), cd: w.reduce((a, r) => a + r[2], 0) / w.length, periods: up.length - 1, mean, stretch: len / L - 1 };
      }
    };
  }
  // Eel-like swimmer that starts from rest: Kern & Koumoutsakos, J. Exp. Biol. 209 (2006), two-dimensional case; res = cells per body length
  if (name === 'swimmer') {
    const L = res, T = Math.round(0.54 * L / 0.035), s = create({ ...base, nx: 8 * L, ny: 4 * L, nu: 1.4e-4 * L * L / T, forced: true, bc: { left: 'periodic', right: 'periodic', bottom: 'periodic', top: 'periodic' } });
    const wave = (q, t) => { // slope of y = 0.125 (s + 0.03125) / 1.03125 sin(2 pi (s - t)), opened over the first beat
      const z = t / T, g = z < 1 ? Math.sin(Math.PI * z / 2) : 1, k = 2 * Math.PI, a = 0.125 / 1.03125;
      return Math.asin(g * a * (Math.sin(k * (q - z)) + k * (q + 0.03125) * Math.cos(k * (q - z))));
    };
    const width = q => (q < 0.04 ? Math.sqrt(Math.max(0, 0.08 * q - q * q)) : q < 0.95 ? 0.04 - 0.03 * (q - 0.04) / 0.91 : 0.01 * (1 - q) / 0.05);
    const f = createSwimmer(s, { length: L, x: 6.5 * L, y: 2 * L, width, angle: wave, wrap: true, segments: L }), hist = [], end = 10 * T, before = () => { s.gx.fill(0); s.gy.fill(0); f.step(); };
    const E = Math.round(T / 100);
    return {
      s, body: f, hist, advance(q) { for (let a = 0; a < q && s.step < end; a += E) { s.run(E, before); const v = f.v; hist.push([s.step / T, v[0] * T / L, v[1] * T / L, f.p.phi]); } return s.step / end; },
      result() {
        const per = k => { const h = hist.filter(r => r[0] > k && r[0] <= k + 1), a = q => h.reduce((x, r) => x + r[q], 0) / h.length; const mx = a(1), my = a(2), U = Math.hypot(mx, my), n = h.map(r => (-r[1] * my + r[2] * mx) / U); return [U, (Math.max(...n) - Math.min(...n)) / 2]; };
        const all = Array.from({ length: 10 }, (_, k) => per(k)), e = all[9]; return { L, T, steps: s.step, U: e[0], lateral: e[1], history: all.map(a => +a[0].toFixed(4)) };
      }
    };
  }
  // Fluid between a turning inner and a resting outer cylinder, compared with the exact solution; res = cells across the box
  if (name === 'couette') {
    const N = res, R1 = 0.1275 * N, R2 = 0.4183 * N, C = N / 2, w = 7.2 / N ** 2, T = Math.round(20000 * (N / 60) ** 2), s = create({ ...base, nx: N, ny: N, nu: 0.1, bc: { left: 'wall', right: 'wall', bottom: 'wall', top: 'wall' } });
    s.setObstacle((i, j) => { const r = Math.hypot(i + 0.5 - C, j + 0.5 - C); return Math.min(r - R1, R2 - r); }); s.setSpin(C, C, w, R1 + 3);
    return {
      s, advance(m) { s.run(Math.min(m, T - s.step)); return s.step / T; },
      result() {
        const q = w * R1 * R1 / (R2 * R2 - R1 * R1); let e = 0, m = 0;
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const c = s.id(i, j), x = i + 0.5 - C, y = j + 0.5 - C, r = Math.hypot(x, y), u = q * (R2 * R2 / r - r); if (s.solid[c]) continue; e += (s.ux[c] + u * y / r) ** 2 + (s.uy[c] - u * x / r) ** 2; m += u * u; }
        return { N, steps: s.step, error: Math.sqrt(e / m) };
      }
    };
  }
  // Turning cylinder at Reynolds number 200, after Mittal & Kumar, J. Fluid Mech. 476 (2003): 'spin-1.8' = surface at 1.8 times the stream
  if (name.startsWith('spin')) {
    const D = res, a = +name.split('-')[1], V = 0.05, nx = 30 * D, ny = 24 * D, cx = 10 * D, cy = 12 * D, T = 200 * D / V, hist = [];
    const kick = t => { const z = t * V / D / 15; return z < 1 ? 0.07 * Math.sin(2 * Math.PI * z) * Math.sin(Math.PI * z) : 0; };
    const s = create({ ...base, nx, ny, nu: V * D / 200, sponge: 4 * D, spongeNu: 0.1, inlet: (y, t) => [V, V * kick(t)] });
    s.setObstacle((i, j) => Math.hypot(i + 0.5 - cx, j + 0.5 - cy) - D / 2); s.setSpin(cx, cy, -a * V / (D / 2)); s.init(() => [0, V, 0]); // clockwise, so the lift points up
    return {
      s, hist, advance(m) { for (let q = 0; q < m && s.step < T; q += 20) { s.run(20); const [x, y] = s.force, n = 2 / (V * V * D); hist.push([s.step * V / D, x * n, y * n]); } return s.step / T; },
      result() {
        const span = (p, q) => hist.filter(r => r[0] > p && r[0] <= q), mean = (h, k) => h.reduce((v, r) => v + r[k], 0) / h.length, swing = h => (Math.max(...h.map(r => r[2])) - Math.min(...h.map(r => r[2]))) / 2;
        const h = span(150, 200), m = mean(h, 2), up = []; for (let q = 1; q < h.length; q++) if (h[q - 1][2] < m && h[q][2] >= m) up.push(h[q - 1][0] + (h[q][0] - h[q - 1][0]) * (m - h[q - 1][2]) / (h[q][2] - h[q - 1][2]));
        return { D, nx, ny, V, steps: s.step, rate: a, cd: mean(h, 1), cl: m, St: up.length > 2 ? (up.length - 1) / (up[up.length - 1] - up[0]) : 0, swing: swing(h), before: swing(span(100, 150)) };
      }
    };
  }
  // Schaefer & Turek channel with cylinder; res = cells per cylinder diameter (multiple of 10)
  const steady = name === 'dfg-2d-1', D = res, H = 4.1 * D, L = 22 * D, Um = (steady ? 0.8 : 1) / D, Re = steady ? 20 : 100;
  const prof = y => 6 * Um * y * (H - y) / (H * H), up = steady ? 0.2 : 1;
  // start from rest and open the inflow smoothly, otherwise the start-up pressure wave rings in the channel for a long time
  const Tr = (steady ? 10 : 15) * D / Um, ramp = t => (t >= Tr ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * t / Tr));
  // a short sideways nudge starts the vortex street early; it is gone long before anything is measured
  const kick = t => { const z = (t - 0.6 * Tr) / (3 * D / Um); return steady || z <= 0 || z >= 1 ? 0 : 0.5 * Math.sin(Math.PI * z) ** 2; };
  const s = create({ ...base, nx: L, ny: Math.round(H), nu: Um * D / Re, bc: { left: 'inlet', right: 'outlet', bottom: 'wall', top: 'wall' }, inlet: (y, t) => [prof(y) * ramp(t), prof(y) * kick(t)] });
  s.setObstacle((i, j) => Math.hypot(i + 0.5 - 2 * D, j + 0.5 - 2 * D) - D / 2);
  const P = (i, dir) => { const g = m => { const c = s.id(i + dir * m, 2 * D); return (s.rho[c] + s.rho[c - s.sx]) / 6; }; return (15 * g(0) - 10 * g(1) + 3 * g(2)) / 8; };
  const hist = [], every = Math.max(1, Math.round(D / Um / 200)), T = (steady ? 45 : 60) * D / Um;
  return {
    s, hist, advance(m) {
      for (let q = 0; q < m && s.step < T; q += every) {
        s.run(every); const [a, b] = s.force, n = 2 / (Um * Um * D);
        hist.push([s.step * Um / D, a * n, b * n, (P(1.5 * D - 1, -1) - P(2.5 * D, 1)) / (Um * Um) * up * up]);
      }
      return s.step / T;
    },
    result() {
      const out = { D, nx: s.nx, ny: s.ny, Um, steps: s.step };
      if (steady) {
        const e = hist[hist.length - 1], o = hist[Math.floor(hist.length * 0.9)];
        const u = i => { const c = s.id(i, 2 * D); return s.ux[c] + s.ux[c - s.sx]; };
        let i = 2.5 * D; while (i < L - 2 && u(i + 1) < 0) i++;
        const x = i + 0.5 + u(i) / (u(i) - u(i + 1));
        return { ...out, cd: e[1], cl: e[2], dp: e[3], La: (x / D - 2.5) * 0.1, drift: Math.abs(e[1] - o[1]) };
      }
      const h = hist.slice(Math.floor(hist.length * 0.75)), up0 = [];
      const mean = h.reduce((a, r) => a + r[2], 0) / h.length;
      for (let q = 1; q < h.length; q++) if (h[q - 1][2] < mean && h[q][2] >= mean) up0.push(h[q - 1][0] + (h[q][0] - h[q - 1][0]) * (mean - h[q - 1][2]) / (h[q][2] - h[q - 1][2]));
      const period = (up0[up0.length - 1] - up0[0]) / (up0.length - 1);
      const w = h.filter(r => r[0] >= up0[up0.length - 3] && r[0] < up0[up0.length - 2]);
      const pk = w.reduce((a, r) => (r[2] > a[2] ? r : a)), dpT = pk[0] + period / 2;
      const near = h.reduce((a, r) => (Math.abs(r[0] - dpT) < Math.abs(a[0] - dpT) ? r : a));
      const prev = h.filter(r => r[0] >= up0[0] && r[0] < up0[1]);
      const mx = (r, k) => Math.max(...r.map(e => e[k]));
      return { ...out, cdMax: mx(w, 1), clMax: pk[2], St: 1 / period, dp: near[3], periods: up0.length - 1, drift: Math.abs(mx(prev, 2) - pk[2]) };
    }
  };
}
if (typeof module !== 'undefined') { module.exports = makeCase; Object.assign(globalThis, require('./bodies.js')); }
