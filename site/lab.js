/* The virtual water tunnel: fixed grid, shapes as signed distance fields, force statistics, challenge levels.
 * No DOM here. The page runs it in a worker; validation/levels.js runs the same code in Node. */
function createShapes(NX, NY) {
  'use strict';
  const seg = (px, py, ax, ay, bx, by) => {
    const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  };
  const each = (phi, x0, y0, x1, y1, fn) => { // visit cells of a padded box
    const a = Math.max(0, Math.floor(x0)), b = Math.min(NX - 1, Math.ceil(x1)), c = Math.max(0, Math.floor(y0)), d = Math.min(NY - 1, Math.ceil(y1));
    for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) { const k = j * NX + i; phi[k] = fn(i + 0.5, j + 0.5, phi[k]); }
  };
  const PAD = 6;
  const api = {
    empty: () => new Float32Array(NX * NY).fill(99),
    stroke(phi, ax, ay, bx, by, r, erase) {
      each(phi, Math.min(ax, bx) - r - PAD, Math.min(ay, by) - r - PAD, Math.max(ax, bx) + r + PAD, Math.max(ay, by) + r + PAD,
        (x, y, p) => { const d = seg(x, y, ax, ay, bx, by) - r; return erase ? Math.max(p, -d) : Math.min(p, d); });
    },
    poly(phi, pts) {
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      each(phi, Math.min(...xs) - PAD, Math.min(...ys) - PAD, Math.max(...xs) + PAD, Math.max(...ys) + PAD, (x, y, p) => {
        let d = 1e9, inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const [ax, ay] = pts[i], [bx, by] = pts[j];
          d = Math.min(d, seg(x, y, ax, ay, bx, by));
          if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
        }
        return Math.min(p, inside ? -d : d);
      });
    },
    outline(kind, x, y, size, deg) { // polygon of a preset; size = chord / diameter / side in cells
      const a = -deg * Math.PI / 180, out = [], N = 72, put = (u, v) => out.push([x + u * Math.cos(a) - v * Math.sin(a), y + u * Math.sin(a) + v * Math.cos(a)]);
      const h = size / 2;
      if (kind === 'circle') for (let i = 0; i < N; i++) put(h * Math.cos(2 * Math.PI * i / N), h * Math.sin(2 * Math.PI * i / N));
      if (kind === 'square') [[-h, -h], [h, -h], [h, h], [-h, h]].forEach(p => put(...p));
      if (kind === 'plate') [[-h, -2], [h, -2], [h, 2], [-h, 2]].forEach(p => put(...p));
      if (kind === 'triangle') [[-h * 0.87, 0], [h * 0.87, -h], [h * 0.87, h]].forEach(p => put(...p));
      if (kind === 'wing') { // NACA 4-digit, 4% camber at 40% chord, 12% thick (y axis points down on screen)
        const m = 0.04, q = 0.4, t = 0.12, up = [], lo = [];
        for (let i = 0; i <= 40; i++) {
          const c = 0.5 - 0.5 * Math.cos(Math.PI * i / 40);
          const th = 5 * t * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4);
          const z = c < q ? m / q / q * (2 * q * c - c * c) : m / (1 - q) ** 2 * (1 - 2 * q + 2 * q * c - c * c);
          up.push([c, z + th]); lo.push([c, z - th]);
        }
        up.concat(lo.reverse().slice(1, -1)).forEach(([c, z]) => put((c - 0.5) * size, z * size));
      }
      return out;
    },
    area(phi) { // smoothed area of the solid, in cells
      let s = 0; for (let k = 0; k < phi.length; k++) s += Math.max(0, Math.min(1, 0.5 - phi[k])); return s;
    }
  };
  return api;
}

/* y grows upwards in the solver and in every coordinate here; the page flips it when drawing.
 * zone: where drawing is allowed [x0,y0,x1,y1]; budget: ink in cells; base: result with nothing drawn, computed by
 * validation/levels.js with this same code; goals: one, two and three stars; full: right end of the bar. */
function createLevels() {
  'use strict';
  const levels = {
    drag: { Re: 150, budget: 1100, zone: [70, 40, 270, 152], cargo: [['square', 130, 96, 32, 0]], base: 1.761, goals: [0.12, 0.2, 0.29], full: 0.4 },
    calm: { Re: 120, budget: 420, zone: [70, 40, 330, 152], cargo: [['circle', 130, 96, 32, 0]], base: 0.3579, goals: [0.4, 0.6, 0.8], full: 1 },
    lift: { Re: 150, budget: 1100, zone: [90, 46, 210, 146], cargo: [], goals: [2, 2.7, 3.3], full: 4, unit: 'x' },
    post: { Re: 60, budget: 1350, zone: [60, 40, 330, 152], cargo: [], from: [20, 84, 108], gate: [345, 118, 148], goals: [0.4, 0.65, 0.9], full: 1 }
  };
  function score(name, s) {
    const L = levels[name]; let value = 0, weak = false;
    if (name === 'drag') value = 1 - s.cd / L.base;
    if (name === 'calm') value = 1 - s.rms / L.base;
    if (name === 'lift') { value = s.cd > 0.05 ? Math.max(0, s.cl / s.cd) : 0; weak = s.cl < 1; }
    if (name === 'post') value = s.sent ? s.hit / s.sent : 0;
    return { value, weak, stars: weak ? 0 : L.goals.filter(g => value >= g).length };
  }
  return { levels, score };
}

function createLab(createFlowSolver, kernel) {
  'use strict';
  const NX = 480, NY = 192, D = 32, SPONGE = 70;
  const S = createShapes(NX, NY);
  const LEVELS = createLevels().levels;
  // Times are counted in D/U: wait 45, then average over 30.
  let U = 0.1, SETTLE, WINDOW;
  function setU(u) { U = u; SETTLE = Math.round(45 * D / U / 20) * 20; WINDOW = Math.round(30 * D / U / 20) * 20; }
  setU(0.1);
  /* The more of the tunnel a shape blocks, the faster the flow squeezes past it. The lattice speed (that is,
   * the time step) is reduced for large shapes so the local speed stays well below the speed of sound. */
  function speedFor(p) {
    let blocked = 0;
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) if (p[j * NX + i] < 0) { blocked++; break; }
    const want = 0.1 - 0.186 * Math.max(0, blocked / NY - 0.18);
    return [0.1, 0.08, 0.065, 0.05].find(u => u <= want + 1e-3) || 0.04;
  }
  let sim, phi, level = null, Re = 150, t0 = 0, acc, ink = 0, trace, dots, sent, hit, cross, prevCl, meanCl;
  function cargoPhi(l) { const p = S.empty(); if (l) for (const c of l.cargo) S.poly(p, S.outline(...c)); return p; }
  // After every change the inflow swings sideways once, briefly. A perfectly symmetric computed flow would
  // otherwise wait very long before it starts shedding vortices; real tunnels always have such disturbances.
  const nudge = t => { const z = t * U / D / 15; return z < 1 ? 0.07 * Math.sin(2 * Math.PI * z) * Math.sin(Math.PI * z) : 0; };
  // The pump starts from rest over 5 D/U, otherwise a pressure shock runs through the tunnel at the start.
  const open = t => { const z = t * U / D / 5; return z < 1 ? 0.5 - 0.5 * Math.cos(Math.PI * z) : 1; };
  let oldU = U;
  function fresh(reset) {
    const old = sim, k = old ? U / oldU : 1, keepFlow = old && !reset; oldU = U;
    sim = createFlowSolver({ nx: NX, ny: NY, nu: U * D / Re, single: true, kernel, sponge: SPONGE, spongeNu: 0.12, inlet: (y, t) => [U * (reset ? open(t) : 1), U * nudge(t - t0)] });
    if (phi) sim.setObstacle((i, j) => phi[j * NX + i]);
    sim.init(keepFlow ? (x, y) => { // same flow, new time step
      const c = old.id(Math.floor(x), Math.floor(y)); return [old.rho[c] * k * k, old.ux[c] * k, old.uy[c] * k];
    } : () => [0, 0, 0]);
    restart();
  }
  function restart() { t0 = sim.step; acc = { n: 0, cd: 0, cl: 0, cl2: 0 }; dots = []; sent = hit = 0; cross = []; prevCl = 0; meanCl = 0; if (!trace) trace = []; }
  function setPhi(p) {
    phi = p; const u = speedFor(p);
    if (u !== U) { setU(u); fresh(false); }
    else sim.setObstacle((i, j) => p[j * NX + i]);
    ink = S.area(p) - (level ? level.cargoArea : 0); restart();
  }
  function setRe(r) { Re = r; sim.setViscosity(U * D / r); restart(); }
  function load(name) {
    level = name && LEVELS[name] ? { name, ...LEVELS[name] } : null;
    const p = cargoPhi(level); if (level) { level.cargoArea = S.area(p); Re = level.Re; }
    phi = p; trace = []; ink = 0; setU(speedFor(p)); fresh(true); return p;
  }
  function moveDots(dt) {
    const [x0, ya, yb] = level.from, [gx, gya, gyb] = level.gate, t = sim.step - t0;
    // only dots released in this span are scored; one that has not reached the gate by the end counts as missed
    const scored = t >= SETTLE - 15 * D / U && t < SETTLE + 10 * D / U, end = t > SETTLE + WINDOW;
    if (t % (20 * Math.round(0.4 / U)) === 0) for (let k = 0; k < 6; k++) { dots.push([x0, ya + (yb - ya) * (k + 0.5) / 6, t, scored]); if (scored) sent++; }
    const keep = [];
    for (const d of dots) {
      const u = sim.sample(sim.ux, d[0], d[1]), v = sim.sample(sim.uy, d[0], d[1]); // midpoint rule
      const mx = d[0] + 0.5 * dt * u, my = d[1] + 0.5 * dt * v, px = d[0];
      d[0] += dt * sim.sample(sim.ux, mx, my); d[1] += dt * sim.sample(sim.uy, mx, my);
      if (d[3] && !end && px < gx && d[0] >= gx && d[1] >= gya && d[1] <= gyb) { hit++; d[3] = false; } // count each dot once
      if (d[0] < NX - 4 && t - d[2] < 50 * D / U) keep.push(d);
    }
    dots = keep;
  }
  function run(steps) { // multiples of 20
    for (let s = 0; s < steps; s += 20) {
      sim.run(20);
      const t = sim.step - t0, [a, b] = sim.force, cd = 2 * a / (U * U * D), cl = 2 * b / (U * U * D);
      if (!(Math.abs(cd) < 1e4)) { fresh(true); return false; } // blew up: start the flow again and say so
      if (sim.step % (20 * Math.round(0.2 / U)) === 0) { trace.push(cd, cl); if (trace.length > 1000) trace.splice(0, 2); }
      if (level && level.gate) moveDots(20);
      if (t > SETTLE && t <= SETTLE + WINDOW) { acc.n++; acc.cd += cd; acc.cl += cl; acc.cl2 += cl * cl; }
      meanCl += (cl - meanCl) * 0.03 * U;
      if (t > 10 * D / U && prevCl < meanCl && cl >= meanCl) { cross.push(sim.step); if (cross.length > 5) cross.shift(); }
      prevCl = cl;
    }
    for (let c = sim.sx * 9 + 60; c < sim.ux.length; c += 997) if (!(Math.abs(sim.ux[c]) < 0.6)) { fresh(true); return false; }
    return true;
  }
  function stats() {
    const n = acc.n || 1, t = sim.step - t0, cd = acc.cd / n, cl = acc.cl / n, rms = Math.sqrt(Math.max(0, acc.cl2 / n - cl * cl));
    const per = cross.length > 2 ? (cross[cross.length - 1] - cross[0]) / (cross.length - 1) : 0;
    let lo = 9, hi = -9; for (let k = Math.max(1, trace.length - 239); k < trace.length; k += 2) { lo = Math.min(lo, trace[k]); hi = Math.max(hi, trace[k]); }
    const age = cross.length ? sim.step - cross[cross.length - 1] : 1e9;
    return {
      step: sim.step, Re, ink, progress: Math.min(1, t / (SETTLE + WINDOW)), done: t >= SETTLE + WINDOW,
      cd, cl, rms, St: per && age < 2 * per && per * U / D > 1.5 && hi - lo > 0.03 ? D / (per * U) : 0, hit, sent, samples: Math.floor(t / (20 * Math.round(0.2 / U)))
    };
  }
  function pack(out, uv) { // out: vorticity, speed, pressure, distance; uv: velocity (both in units of U)
    const { ux, uy, rho, sx } = sim, o = D / (2 * U);
    for (let j = 0; j < NY; j++) for (let i = 0, k = j * NX, c = sim.id(0, j); i < NX; i++, k++, c++) {
      const l = i ? c - 1 : c, r = i < NX - 1 ? c + 1 : c, b = j ? c - sx : c, a = j < NY - 1 ? c + sx : c;
      out[4 * k] = (uy[r] - uy[l] - ux[a] + ux[b]) * o; out[4 * k + 1] = Math.hypot(ux[c], uy[c]) / U;
      out[4 * k + 2] = rho[c] / 3 / (0.5 * U * U); out[4 * k + 3] = phi[k];
      uv[2 * k] = ux[c] / U; uv[2 * k + 1] = uy[c] / U;
    }
  }
  load(null);
  return { NX, NY, D, get U() { return U; }, LEVELS, shapes: S, load, setPhi, setRe, run, stats, pack, cargoPhi, get trace() { return trace; }, get dots() { return dots; }, get wasm() { return sim.usesWasm; }, get level() { return level; } };
}
if (typeof module !== 'undefined') module.exports = { createShapes, createLevels, createLab };
