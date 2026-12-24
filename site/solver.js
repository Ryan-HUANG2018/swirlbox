/* 2D lattice Boltzmann solver used by the page AND by the offline validation runs.
 *
 * Written from published methods only:
 *   D2Q9 lattice, incompressible equilibrium   He & Luo, J. Stat. Phys. 88 (1997)
 *   collision with separate relaxation rates   Lallemand & Luo, Phys. Rev. E 61 (2000)
 *     (viscosity, bulk viscosity, odd moments)
 *   interpolated bounce-back at curved walls   Bouzidi, Firdaouss & Lallemand, Phys. Fluids 13 (2001)
 *   force by momentum exchange                 Ladd (1994); Mei et al., Phys. Rev. E 65 (2002)
 *   anti-bounce-back pressure outlet           Ginzburg et al. (2008)
 *   body force                                 Guo, Zheng & Shi, Phys. Rev. E 65 (2002)
 *   temperature on a second lattice            Guo, Shi & Zheng, Int. J. Numer. Meth. Fluids 39 (2002); two rates after Ginzburg
 *
 * All quantities are in lattice units (dx = dt = 1, mean density 1, pressure = drho/3).
 * Cell (i,j) has its centre at (i+0.5, j+0.5); domain walls sit exactly on 0, nx, 0, ny.
 * One ghost layer surrounds the domain. Each step first writes the populations that
 * should come back from walls into the "wrong side" cells, then runs one pull-and-collide sweep.
 */
function createFlowSolver(opt) {
  'use strict';
  const CX = [0, 1, 0, -1, 0, 1, -1, -1, 1];
  const CY = [0, 0, 1, 0, -1, 1, 1, -1, -1];
  const OPP = [0, 3, 4, 1, 2, 7, 8, 5, 6];
  const W = [4 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 36, 1 / 36, 1 / 36, 1 / 36];
  const nx = opt.nx, ny = opt.ny, sx = nx + 2, sy = ny + 2, n = sx * sy;
  // bc: left/right/bottom/top, each 'periodic' | 'wall' | 'slip' | 'inlet' | 'outlet'
  const bc = Object.assign({ left: 'inlet', right: 'outlet', bottom: 'slip', top: 'slip' }, opt.bc);
  const oddRate = opt.oddRate || 1.7;                 // relaxation rate of the odd (non-hydrodynamic) moments
  const keep = 1 - (opt.bulkRate || 1);               // relaxation rate of the trace; 1 damps sound waves strongly
  const inlet = opt.inlet || (() => [0, 0]);          // (y in cells, step) -> [ux, uy]
  const wallU = opt.wallU || { bottom: 0, top: 0 };   // tangential speed of bottom / top walls
  const S = k => k * n;
  const Arr = opt.single ? Float32Array : Float64Array; // the live page stores fields in single precision
  const lanes = opt.single ? 4 : 2, bytes = Arr.BYTES_PER_ELEMENT;
  // opt.kernel = { f32, f64 } (kernel.js) switches the inner sweep to WebAssembly; without it plain JavaScript runs
  let wasm = null, wasmForced = null, wasmHeat = null, mem = null, at = 65536;
  if (opt.kernel && typeof WebAssembly !== 'undefined' && nx % lanes === 0) try {
    mem = new WebAssembly.Memory({ initial: 2 + Math.ceil(((23 + (opt.forced ? 2 : 0) + (opt.heat ? 11 : 0)) * n + sx + 400) * bytes / 65536) });
    const raw = Uint8Array.from(atob(opt.single ? opt.kernel.f32 : opt.kernel.f64), ch => ch.charCodeAt(0));
    const ex = new WebAssembly.Instance(new WebAssembly.Module(raw), { env: { memory: mem } }).exports;
    wasm = ex.sweep; wasmForced = ex.sweepForced; wasmHeat = ex.heat;
  } catch (e) { wasm = null; }
  const alloc = (m, T) => {
    if (!wasm) return new T(m);
    const v = new T(mem.buffer, at, m); at += Math.ceil(m * T.BYTES_PER_ELEMENT / 16) * 16; return v;
  };
  let A = alloc(9 * n, Arr), B = alloc(9 * n, Arr);
  const rho = alloc(n, Arr), ux = alloc(n, Arr), uy = alloc(n, Arr);
  const solid = new Uint8Array(n);
  const wp = alloc(sx, Arr), wm = alloc(n, Arr).fill(oddRate); // relaxation rates per column
  const mask = alloc(n * bytes / 4, Int32Array).fill(-1); // all-ones bits = fluid
  const gx = opt.forced ? alloc(n, Arr) : null, gy = opt.forced ? alloc(n, Arr) : null; // force per cell, set by the caller
  let GA = null, GB = null, temp = null, heatW; if (opt.heat) { GA = alloc(5 * n, Arr); GB = alloc(5 * n, Arr); temp = alloc(n, Arr); }
  let nu = opt.nu, step = 0, linkCell = new Int32Array(0), linkDir, linkQ, linkFar, linkU = null, spin = 0, nl = 0;
  let fx = 0, fy = 0;
  const id = (i, j) => (j + 1) * sx + i + 1;

  function setViscosity(v) {
    nu = v;
    const sp = opt.sponge || 0; // optional damping zone (cells) before the outlet
    for (let i = 0; i < sx; i++) {
      let t = 3 * v;
      if (sp > 0) { const s = Math.max(0, (i - 1 - (nx - sp)) / sp); t += 3 * (opt.spongeNu || 0.1) * s * s; }
      wp[i] = 1 / (t + 0.5);
    }
    wallRates();
  }
  /* Cells next to an obstacle use the odd rate that puts the wall in the right place at any viscosity
   * (product of the two relaxation times minus one half = 3/16); all others use the more robust oddRate. */
  function wallRates() {
    wm.fill(oddRate);
    for (let l = 0; l < nl; l++) { const c = linkCell[l]; wm[c] = 1 / ((opt.magic || 3 / 16) / (1 / wp[c % sx] - 0.5) + 0.5); }
  }
  function feq(k, r, u, v) {
    const cu = CX[k] * u + CY[k] * v;
    return W[k] * (r + 3 * cu + 4.5 * cu * cu - 1.5 * (u * u + v * v));
  }
  function init(fn) { // fn(x, y) -> [pressure/(1/3) i.e. drho, ux, uy]
    for (let j = -1; j <= ny; j++) for (let i = -1; i <= nx; i++) {
      const c = id(i, j), s = solid[c] ? [0, 0, 0] : fn(i + 0.5, j + 0.5);
      rho[c] = s[0]; ux[c] = s[1]; uy[c] = s[2];
      for (let k = 0; k < 9; k++) A[S(k) + c] = B[S(k) + c] = feq(k, s[0], s[1], s[2]);
    }
    step = 0; fx = fy = 0;
  }
  /* Obstacle from a signed distance function sampled at cell centres (negative inside).
   * Wall position on each link comes from linear interpolation of the distance. */
  function setObstacle(phi) { // phi(i, j) for cell indices, or null
    const L = [], D = [], Q = [], F = [], was = solid.slice();
    if (!phi) solid.fill(0);
    else for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) solid[id(i, j)] = phi(i, j) < 0 ? 1 : 0;
    if (phi) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = id(i, j);
      if (solid[c]) continue;
      for (let k = 1; k < 9; k++) {
        const a = i + CX[k], b = j + CY[k];
        if (a < 0 || b < 0 || a >= nx || b >= ny || !solid[id(a, b)]) continue;
        const pf = phi(i, j), ps = phi(a, b);
        let q = Math.min(0.999, Math.max(0.001, pf / (pf - ps)));
        const ba = i - CX[k], bb = j - CY[k];
        const ok = ba >= 0 && bb >= 0 && ba < nx && bb < ny && !solid[id(ba, bb)];
        if (!ok && q < 0.5) q = 0.5; // no second fluid cell behind: plain half-way bounce-back
        L.push(c); D.push(k); Q.push(q); F.push(ok ? id(ba, bb) : c);
      }
    }
    // cells that were solid and are fluid now start at rest with the mean density of fluid neighbours
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = id(i, j);
      if (solid[c]) { ux[c] = uy[c] = rho[c] = 0; continue; }
      if (!was[c]) continue;
      let r = 0, m = 0;
      for (let k = 1; k < 9; k++) { const d = c + CX[k] + CY[k] * sx; if (!solid[d] && !was[d]) { r += rho[d]; m++; } }
      r = m ? r / m : 0;
      for (let k = 0; k < 9; k++) A[S(k) + c] = feq(k, r, 0, 0);
      rho[c] = r; ux[c] = uy[c] = 0;
    }
    for (let c = 0; c < n; c++) for (let b = 0; b < bytes / 4; b++) mask[c * bytes / 4 + b] = solid[c] ? 0 : -1;
    nl = L.length; linkCell = Int32Array.from(L); linkDir = Uint8Array.from(D);
    linkQ = Float64Array.from(Q); linkFar = Int32Array.from(F);
    linkU = null; spin = 0; wallRates();
  }
  /* Let the obstacle's surface turn about (x, y) with angular speed w (anticlockwise positive) while its outline stays put:
   * only meaningful for a circle. The moving wall adds 6 W c.u to what bounces back, u taken at the wall point of each link. */
  function setSpin(x, y, w, reach) { // walls farther than reach from (x, y) stay still
    if (!linkU) {
      linkU = new Float64Array(nl);
      for (let l = 0; l < nl; l++) {
        const c = linkCell[l], k = linkDir[l], i = c % sx - 1, j = Math.floor(c / sx) - 1;
        const rx = i + 0.5 + linkQ[l] * CX[k] - x, ry = j + 0.5 + linkQ[l] * CY[k] - y;
        linkU[l] = Math.hypot(rx, ry) > (reach || Infinity) ? 0 : 6 * W[k] * (CX[k] * ry - CY[k] * rx); // minus c.u for unit speed, u = (-ry, rx): the link points into the wall
      }
    }
    spin = w;
  }

  function edge(side, i, j, k) { // ghost cell (i,j), population k entering the domain
    const g = id(i, j), t = id(i + CX[k], j + CY[k]), o = OPP[k];
    if (side === 'periodic') { A[S(k) + g] = A[S(k) + id((i + nx) % nx, (j + ny) % ny)]; return; }
    if (side === 'slip') { // specular reflection at a horizontal wall
      const m = CX[k] === 0 ? o : (CY[k] > 0 ? (CX[k] > 0 ? 8 : 7) : (CX[k] > 0 ? 5 : 6));
      A[S(k) + g] = A[S(m) + id(i, j + CY[k])]; return;
    }
    if (side === 'outlet') { // pressure fixed to zero, velocity taken from the last cell
      const u = ux[t], v = uy[t], cu = CX[k] * u + CY[k] * v;
      A[S(k) + g] = -A[S(o) + t] + 2 * W[k] * (4.5 * cu * cu - 1.5 * (u * u + v * v)); return;
    }
    let u = 0, v = 0;
    if (side === 'inlet') { const w = inlet(j + 0.5 + 0.5 * CY[k], step); u = w[0]; v = w[1]; }
    else if (side === 'bottomwall') u = wallU.bottom || 0;
    else if (side === 'topwall') u = wallU.top || 0;
    A[S(k) + g] = A[S(o) + t] + 6 * W[k] * (CX[k] * u + CY[k] * v);
  }
  const vert = s => (s === 'wall' ? 'sidewall' : s);
  const bot = bc.bottom === 'wall' ? 'bottomwall' : bc.bottom, top = bc.top === 'wall' ? 'topwall' : bc.top;
  const lef = vert(bc.left), rig = vert(bc.right);
  function boundaries() {
    for (let i = 0; i < nx; i++) {
      edge(bot, i, -1, 2); if (i < nx - 1) edge(bot, i, -1, 5); if (i > 0) edge(bot, i, -1, 6);
      edge(top, i, ny, 4); if (i > 0) edge(top, i, ny, 7); if (i < nx - 1) edge(top, i, ny, 8);
    }
    for (let j = 0; j < ny; j++) {
      edge(lef, -1, j, 1); if (j < ny - 1) edge(lef, -1, j, 5); if (j > 0) edge(lef, -1, j, 8);
      edge(rig, nx, j, 3); if (j < ny - 1) edge(rig, nx, j, 6); if (j > 0) edge(rig, nx, j, 7);
    }
    // corners: a no-slip wall wins, then inlet/outlet; both-periodic wraps
    const cor = (h, v) => (/wall/.test(v) ? v : h === 'periodic' && v === 'slip' ? 'slipcorner' : h);
    const put = (h, v, i, j, k) => {
      const s = cor(h, v);
      if (s === 'slipcorner') { const m = CY[k] > 0 ? (CX[k] > 0 ? 8 : 7) : (CX[k] > 0 ? 5 : 6); A[S(k) + id(i, j)] = A[S(m) + id((i + nx) % nx, j + CY[k])]; }
      else edge(s, i, j, k);
    };
    put(lef, bot, -1, -1, 5); put(rig, bot, nx, -1, 6); put(rig, top, nx, ny, 7); put(lef, top, -1, ny, 8);
  }
  function walls() { // curved / drawn obstacles
    let px = 0, py = 0;
    for (let l = 0; l < nl; l++) {
      const c = linkCell[l], k = linkDir[l], o = OPP[k], q = linkQ[l], out = A[k * n + c];
      const turn = spin ? spin * linkU[l] : 0;
      const back = q < 0.5 ? 2 * q * out + (1 - 2 * q) * A[k * n + linkFar[l]] + turn
        : (out + (2 * q - 1) * A[o * n + c] + turn) / (2 * q);
      A[o * n + c + CX[k] + CY[k] * sx] = back;
      px += CX[k] * (out + back); py += CY[k] * (out + back);
    }
    fx = px; fy = py;
  }
  function sweep() {
    if (wasm) {
      if (gx) wasmForced(gx.byteOffset, gy.byteOffset, A.byteOffset, B.byteOffset, rho.byteOffset, ux.byteOffset, uy.byteOffset, mask.byteOffset, wp.byteOffset, wm.byteOffset, nx, ny, keep);
      else wasm(A.byteOffset, B.byteOffset, rho.byteOffset, ux.byteOffset, uy.byteOffset, mask.byteOffset, wp.byteOffset, wm.byteOffset, nx, ny, keep);
      const x = A; A = B; B = x; step++; return;
    }
    const a = A, b = B, n1 = n, n2 = 2 * n, n3 = 3 * n, n4 = 4 * n, n5 = 5 * n, n6 = 6 * n, n7 = 7 * n, n8 = 8 * n;
    for (let j = 1; j <= ny; j++) {
      let c = j * sx + 1;
      for (let i = 1; i <= nx; i++, c++) {
        if (solid[c]) continue;
        const f0 = a[c], f1 = a[n1 + c - 1], f2 = a[n2 + c - sx], f3 = a[n3 + c + 1], f4 = a[n4 + c + sx],
          f5 = a[n5 + c - 1 - sx], f6 = a[n6 + c + 1 - sx], f7 = a[n7 + c + 1 + sx], f8 = a[n8 + c - 1 + sx];
        const r = f0 + f1 + f2 + f3 + f4 + f5 + f6 + f7 + f8;
        const X = gx ? gx[c] : 0, Y = gx ? gy[c] : 0, u = f1 + f5 + f8 - f3 - f6 - f7 + 0.5 * X, v = f2 + f5 + f6 - f4 - f7 - f8 + 0.5 * Y;
        rho[c] = r; ux[c] = u; uy[c] = v;
        // second moments of the non-equilibrium part: difference N, shear P, trace T
        const o = 1 - wp[i], m = wm[c], u2 = u * u, v2 = v * v, a13 = f1 + f3, a24 = f2 + f4, d57 = f5 + f7, d68 = f6 + f8;
        const h = 0.5 + 0.5 * o, hm = 1 - 0.5 * m; // Guo force, by moment
        const N = o * (a13 - a24 - (u2 - v2)) * 0.25 + h * (u * X - v * Y) * 0.5, P = o * (d57 - d68 - u * v) * 0.25 + h * (u * Y + v * X) * 0.25;
        const T = keep * (a13 + a24 + 2 * (d57 + d68) - (r * (2 / 3) + u2 + v2)) + (1 + keep) * (u * X + v * Y);
        const z = r - 1.5 * (u2 + v2), d = u + v, e = v - u, T12 = T * (1 / 12);
        b[c] = z * (4 / 9) - T * (2 / 3);
        let q = (z + 4.5 * u2) * (1 / 9) + T12 + N, t = 0.5 * (f1 - f3); t = t - m * (t - u * (1 / 3)) + hm * X * (1 / 3);
        b[n1 + c] = q + t; b[n3 + c] = q - t;
        q = (z + 4.5 * v2) * (1 / 9) + T12 - N; t = 0.5 * (f2 - f4); t = t - m * (t - v * (1 / 3)) + hm * Y * (1 / 3);
        b[n2 + c] = q + t; b[n4 + c] = q - t;
        q = (z + 4.5 * d * d) * (1 / 36) + T12 + P; t = 0.5 * (f5 - f7); t = t - m * (t - d * (1 / 12)) + hm * (X + Y) * (1 / 12);
        b[n5 + c] = q + t; b[n7 + c] = q - t;
        q = (z + 4.5 * e * e) * (1 / 36) + T12 - P; t = 0.5 * (f6 - f8); t = t - m * (t - e * (1 / 12)) + hm * (Y - X) * (1 / 12);
        b[n6 + c] = q + t; b[n8 + c] = q - t;
      }
    }
    A = b; B = a; step++;
  }
  /* What cell c would receive this step without any force: density in P[0], momentum in P[1], P[2]. */
  const P3 = new Float64Array(3);
  function peek(c) {
    const f1 = A[n + c - 1], f2 = A[2 * n + c - sx], f3 = A[3 * n + c + 1], f4 = A[4 * n + c + sx],
      f5 = A[5 * n + c - 1 - sx], f6 = A[6 * n + c + 1 - sx], f7 = A[7 * n + c + 1 + sx], f8 = A[8 * n + c - 1 + sx];
    P3[0] = A[c] + f1 + f2 + f3 + f4 + f5 + f6 + f7 + f8; P3[1] = f1 + f5 + f8 - f3 - f6 - f7; P3[2] = f2 + f5 + f6 - f4 - f7 - f8;
    return P3;
  }

  /* Temperature: D2Q5, weights 1/3 and 1/6, diffusivity = (1/rate - 1/2)/3.
   * walls: { left, right, bottom, top }, each a number (fixed temperature), null (insulated) or 'periodic'. */
  let kappa = 0, heatWalls = null;
  const HX = [0, 1, 0, -1, 0], HY = [0, 0, 1, 0, -1], HO = [0, 3, 4, 1, 2];
  function setHeat(k, w) { kappa = k; if (w) heatWalls = w; const t = 3 * k; heatW = [1 / (t + 0.5), 1 / (1 / (4 * t) + 0.5)]; } // product of the two times: 1/4
  function initHeat(fn) {
    for (let j = -1; j <= ny; j++) for (let i = -1; i <= nx; i++) {
      const c = id(i, j), t = fn(i + 0.5, j + 0.5); temp[c] = t;
      for (let k = 0; k < 5; k++) GA[S(k) + c] = GB[S(k) + c] = k ? t * (1 / 6 + 0.5 * (HX[k] * ux[c] + HY[k] * uy[c])) : t / 3;
    }
  }
  function addHeat(c, d) { GA[c] += d / 3; for (let k = 1; k < 5; k++) GA[S(k) + c] += d / 6; }
  const heatIn = { left: 0, right: 0, bottom: 0, top: 0 }; // heat entering through each wall during the last step
  function heatStep() {
    const side = (name, i, j, k) => {
      const w = heatWalls[name], g = S(k) + id(i, j), t = id(i + HX[k], j + HY[k]);
      if (w === 'periodic') { GA[g] = GA[S(k) + id((i + nx) % nx, (j + ny) % ny)]; return; }
      const out = GA[S(HO[k]) + t]; GA[g] = w === null ? out : -out + w / 3; heatIn[name] += GA[g] - out;
    };
    heatIn.left = heatIn.right = heatIn.bottom = heatIn.top = 0;
    for (let i = 0; i < nx; i++) { side('bottom', i, -1, 2); side('top', i, ny, 4); }
    for (let j = 0; j < ny; j++) { side('left', -1, j, 1); side('right', nx, j, 3); }
    if (wasm) wasmHeat(GA.byteOffset, GB.byteOffset, temp.byteOffset, ux.byteOffset, uy.byteOffset, mask.byteOffset, nx, ny, heatW[0], heatW[1]);
    else {
      const [wo, we] = heatW, a = GA, b = GB;
      for (let j = 1; j <= ny; j++) for (let i = 1, c = j * sx + 1; i <= nx; i++, c++) {
        const g0 = a[c], g1 = a[n + c - 1], g2 = a[2 * n + c - sx], g3 = a[3 * n + c + 1], g4 = a[4 * n + c + sx], T = g0 + g1 + g2 + g3 + g4, q = T / 6;
        temp[c] = T;
        let p = 0.5 * (g1 + g3), m = 0.5 * (g1 - g3); p -= we * (p - q); m -= wo * (m - 0.5 * T * ux[c]); b[n + c] = p + m; b[3 * n + c] = p - m;
        p = 0.5 * (g2 + g4); m = 0.5 * (g2 - g4); p -= we * (p - q); m -= wo * (m - 0.5 * T * uy[c]); b[2 * n + c] = p + m; b[4 * n + c] = p - m;
        b[c] = g0 - we * (g0 - T / 3);
      }
    }
    const x = GA; GA = GB; GB = x;
  }
  /* before(): called each step once the incoming populations are known, to set gx, gy */
  function run(steps, before) { for (let s = 0; s < steps; s++) { boundaries(); walls(); if (before) before(); sweep(); if (GA) heatStep(); } }
  function sample(field, x, y) { // bilinear between cell centres, position in cells
    const i = Math.max(0, Math.min(nx - 2, Math.floor(x - 0.5))), j = Math.max(0, Math.min(ny - 2, Math.floor(y - 0.5)));
    const a = x - 0.5 - i, b = y - 0.5 - j, c = id(i, j);
    return (1 - a) * (1 - b) * field[c] + a * (1 - b) * field[c + 1] + (1 - a) * b * field[c + sx] + a * b * field[c + sx + 1];
  }
  setViscosity(nu); init(() => [0, 0, 0]);
  return {
    nx, ny, sx, sy, id, rho, ux, uy, solid, gx, gy, temp, heatIn, run, init, peek, setHeat, initHeat, addHeat, setObstacle, setSpin, setViscosity, sample,
    get force() { return [fx, fy]; }, get step() { return step; }, get links() { return nl; }, get nu() { return nu; }, get usesWasm() { return !!wasm; }
  };
}
if (typeof module !== 'undefined') module.exports = createFlowSolver;
