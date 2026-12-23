/* Bodies that move and bend in the water. Everything is in lattice units (cell = time step = density = 1).
 *
 * Published methods used here:
 *   immersed boundary, direct forcing            Peskin, Acta Numerica 11 (2002); Uhlmann, J. Comput. Phys. 209 (2005)
 *   3-point smoothed delta function              Roma, Peskin & Berger, J. Comput. Phys. 153 (1999)
 *   flag as an inextensible bending filament     Huang, Shin & Sung, J. Comput. Phys. 226 (2007)
 *   constraints solved to round-off              Ryckaert, Ciccotti & Berendsen, J. Comput. Phys. 23 (1977)
 *   self-propelled swimmer by momentum projection  Shirgaonkar, MacIver & Patankar, J. Comput. Phys. 228 (2009)
 *   membrane with springs, bending, fixed area   Tsubota, Wada & Yamaguchi, J. Biomech. Sci. Eng. 1 (2006)
 */
function ROMA(r) { r = Math.abs(r); return r <= 0.5 ? (1 + Math.sqrt(1 - 3 * r * r)) / 3 : r < 1.5 ? (5 - 3 * r - Math.sqrt(Math.max(0, 1 - 3 * (1 - r) * (1 - r)))) / 6 : 0; }

/* Interpolation from cells to a point and back, with the same weights both ways. wrap: periodic in x. */
function createStencil(sim, count, wrap) {
  'use strict';
  const cells = new Int32Array(9 * count), w = new Float64Array(9 * count), { nx, ny, id } = sim;
  return {
    place(k, x, y) {
      const i = Math.floor(x), j = Math.floor(y);
      const a = [ROMA(x - i + 0.5), ROMA(x - i - 0.5), ROMA(x - i - 1.5)], b = [ROMA(y - j + 0.5), ROMA(y - j - 0.5), ROMA(y - j - 1.5)];
      for (let q = 0, m = 9 * k; q < 3; q++) for (let p = 0; p < 3; p++, m++) {
        const I = wrap ? ((i + p - 1) % nx + nx) % nx : i + p - 1, J = j + q - 1, ok = I >= 0 && J >= 0 && I < nx && J < ny;
        cells[m] = ok ? id(I, J) : 0; w[m] = ok ? a[p] * b[q] : 0; // cell 0 is a ghost corner and carries no weight
      }
    },
    gather(k, field) { let s = 0; for (let m = 9 * k; m < 9 * k + 9; m++) s += w[m] * field[cells[m]]; return s; },
    incoming(k, out) { // velocity the point would see this step if nothing pushed the water
      let u = 0, v = 0; for (let m = 9 * k; m < 9 * k + 9; m++) if (w[m]) { const p = sim.peek(cells[m]); u += w[m] * p[1]; v += w[m] * p[2]; }
      out[0] = u; out[1] = v;
    },
    spread(k, fx, fy) { for (let m = 9 * k; m < 9 * k + 9; m++) if (w[m]) { sim.gx[cells[m]] += w[m] * fx; sim.gy[cells[m]] += w[m] * fy; } }
  };
}

/* A flag: pinned (or clamped) at its first point, cannot stretch, resists bending.
 * M: mass per length; K: bending stiffness; g: acceleration [x, y]. */
function createFlag(sim, o) {
  'use strict';
  const N = o.points, ds = o.length / (N - 1), n = N, g = o.g || [0, 0]; let M = o.M, KB = o.K;
  const S = createStencil(sim, N, false), k4 = 4; // 4 = 2 / (sum of squared weights across the line, 1/2)
  const x = new Float64Array(n), y = new Float64Array(n), xo = new Float64Array(n), yo = new Float64Array(n), len = new Float64Array(n).fill(ds);
  len[0] = len[n - 1] = ds / 2;
  const reset = (px, py, angle) => { for (let k = 0; k < n; k++) { x[k] = xo[k] = px + k * ds * Math.cos(angle); y[k] = yo[k] = py + k * ds * Math.sin(angle); } };
  reset(o.x, o.y, o.angle || 0);
  // implicit bending: pentadiagonal matrix, factorised once (rows 1..n-1, row 0 is held)
  const L1 = new Float64Array(n), L2 = new Float64Array(n), Di = new Float64Array(n), rowG = new Float64Array(n);
  function factor() {
    const a = Array.from({ length: n }, () => new Float64Array(3)), kb = KB / ds ** 3, c = [1, -2, 1]; // a[i][d] = A(i, i+d)
    for (let k = 0; k < n; k++) a[k][0] = len[k] * (M + k4);
    for (let k = 1; k < n - 1; k++) for (let p = 0; p < 3; p++) for (let q = p; q < 3; q++) a[k - 1 + p][q - p] += kb * c[p] * c[q];
    if (o.clamped) a[1][0] += 2 * kb; // mirror point behind the pin: curvature there is 2 (y1 - y0) / ds^2, half weight
    rowG[1] = a[0][1]; if (n > 2) rowG[2] = a[0][2];
    for (let k = 1; k < n; k++) { // LDL^T
      L2[k] = k > 2 ? a[k - 2][2] / Di[k - 2] : 0;
      L1[k] = k > 1 ? (a[k - 1][1] - (k > 2 ? L2[k] * Di[k - 2] * L1[k - 1] : 0)) / Di[k - 1] : 0;
      Di[k] = a[k][0] - (k > 1 ? L1[k] * L1[k] * Di[k - 1] : 0) - (k > 2 ? L2[k] * L2[k] * Di[k - 2] : 0);
    }
  }
  factor();
  function solve(b) {
    for (let k = 2; k < n; k++) b[k] -= L1[k] * b[k - 1] + (k > 2 ? L2[k] * b[k - 2] : 0);
    for (let k = 1; k < n; k++) b[k] /= Di[k];
    for (let k = n - 2; k > 0; k--) b[k] -= L1[k + 1] * b[k + 1] + (k < n - 2 ? L2[k + 2] * b[k + 2] : 0);
  }
  const bx = new Float64Array(n), by = new Float64Array(n), us = new Float64Array(n), vs = new Float64Array(n), t2 = [0, 0], ex = new Float64Array(n), ey = new Float64Array(n);
  const lo = new Float64Array(n), di = new Float64Array(n), up = new Float64Array(n), rh = new Float64Array(n), fx = new Float64Array(n), fy = new Float64Array(n);
  function step() {
    for (let k = 0; k < n; k++) {
      S.place(k, x[k], y[k]); S.incoming(k, t2); us[k] = t2[0]; vs[k] = t2[1];
      bx[k] = len[k] * (M * (2 * x[k] - xo[k] + g[0]) + k4 * (x[k] + us[k])) + ex[k];
      by[k] = len[k] * (M * (2 * y[k] - yo[k] + g[1]) + k4 * (y[k] + vs[k])) + ey[k];
    }
    bx[0] = x[0]; by[0] = y[0];
    for (let k = 1; k < 3 && k < n; k++) { bx[k] -= rowG[k] * x[0]; by[k] -= rowG[k] * y[0]; }
    if (o.clamped) { const kb = 2 * KB / ds ** 3; bx[1] += kb * (x[0] + ds); by[1] += kb * y[0]; }
    solve(bx); solve(by);
    for (let it = 0; it < 4; it++) { // bring every segment back to its length
      let worst = 0; const W = k => (k ? 1 / (len[k] * (M + k4)) : 0);
      for (let s = 0; s < n - 1; s++) {
        const dx = bx[s + 1] - bx[s], dy = by[s + 1] - by[s], c = dx * dx + dy * dy - ds * ds; worst = Math.max(worst, Math.abs(c)); rh[s] = -c;
        di[s] = 4 * (W(s) + W(s + 1)) * (dx * dx + dy * dy);
        lo[s] = s ? -4 * W(s) * (dx * (bx[s] - bx[s - 1]) + dy * (by[s] - by[s - 1])) : 0;
        up[s] = s < n - 2 ? -4 * W(s + 1) * (dx * (bx[s + 2] - bx[s + 1]) + dy * (by[s + 2] - by[s + 1])) : 0;
      }
      if (worst < 1e-10 * ds * ds) break;
      for (let s = 1; s < n - 1; s++) { const m = lo[s] / di[s - 1]; di[s] -= m * up[s - 1]; rh[s] -= m * rh[s - 1]; }
      for (let s = n - 2; s >= 0; s--) rh[s] = (rh[s] - (s < n - 2 ? up[s] * rh[s + 1] : 0)) / di[s];
      let px = 0, py = 0;
      for (let s = 0; s < n - 1; s++) { // displacement = W * gradient * multiplier
        const dx = 2 * rh[s] * (bx[s + 1] - bx[s]), dy = 2 * rh[s] * (by[s + 1] - by[s]), w = W(s);
        lo[s] = w * (px - dx); up[s] = w * (py - dy); px = dx; py = dy;
      }
      for (let s = 0; s < n - 1; s++) { bx[s] += lo[s]; by[s] += up[s]; }
      bx[n - 1] += W(n - 1) * px; by[n - 1] += W(n - 1) * py;
    }
    let Fx = 0, Fy = 0;
    for (let k = 0; k < n; k++) {
      fx[k] = k4 * len[k] * (bx[k] - x[k] - us[k]); fy[k] = k4 * len[k] * (by[k] - y[k] - vs[k]); S.spread(k, fx[k], fy[k]); Fx -= fx[k]; Fy -= fy[k];
      xo[k] = x[k]; yo[k] = y[k]; x[k] = bx[k]; y[k] = by[k];
    }
    api.force[0] = Fx; api.force[1] = Fy; ex.fill(0); ey.fill(0);
  }
  const api = { n, x, y, ex, ey, ds, force: [0, 0], step, reset, set(m, k) { M = m; KB = k; factor(); } };
  return api;
}

/* A neutrally buoyant swimmer. Its body wave is prescribed; where it goes is not: every step the water it covers is given
 * the wave's velocity plus the one shift and turn that keep the momentum of water and body together unchanged.
 * width(s): half width; angle(s, t): direction of the midline at arc position s (0 head, 1 tail). Lengths in cells. */
function createSwimmer(sim, o) {
  'use strict';
  const m = o.segments || Math.max(24, Math.round(o.length / 3)), Lb = o.length, h = Lb / m, { nx, ny, id } = sim;
  const wid = Float64Array.from({ length: m + 1 }, (_, k) => o.width(k / m) * Lb), reach = Math.max(...wid) + 1.6;
  let bx = new Float64Array(m + 1), by = new Float64Array(m + 1), px = new Float64Array(m + 1), py = new Float64Array(m + 1), an = new Float64Array(m), pa = new Float64Array(m);
  const X = new Float64Array(m + 1), Y = new Float64Array(m + 1), best = new Float32Array(sim.sx * sim.sy).fill(9), seg = new Int32Array(sim.sx * sim.sy), at = new Float32Array(sim.sx * sim.sy);
  let list = new Int32Array(4096), cnt = 0, time = 0, vx = 0, vy = 0, om = 0;
  const p = { x: o.x, y: o.y, phi: o.phi || 0 };
  function shape(t) { // body frame, middle of the body at the origin
    [bx, px] = [px, bx]; [by, py] = [py, by]; [an, pa] = [pa, an];
    let a = 0, b = 0, ma = 0, mb = 0; bx[0] = by[0] = 0;
    for (let k = 0; k < m; k++) { an[k] = o.angle((k + 0.5) / m, t); a += h * Math.cos(an[k]); b += h * Math.sin(an[k]); bx[k + 1] = a; by[k + 1] = b; }
    for (let k = 0; k <= m; k++) { ma += bx[k]; mb += by[k]; } ma /= m + 1; mb /= m + 1;
    for (let k = 0; k <= m; k++) { bx[k] -= ma; by[k] -= mb; }
  }
  shape(0); shape(0);
  const wrapped = !!o.wrap, cell = (i, j) => (wrapped ? id(((i % nx) + nx) % nx, ((j % ny) + ny) % ny) : id(i, j));
  function world() { const c = Math.cos(p.phi), s = Math.sin(p.phi); for (let k = 0; k <= m; k++) { X[k] = p.x + c * bx[k] - s * by[k]; Y[k] = p.y + s * bx[k] + c * by[k]; } }
  let CXs = new Float64Array(4096), CYs = new Float64Array(4096);
  function cover() { // cells touched by the body, their distance to its surface and nearest midline segment
    for (let q = 0; q < cnt; q++) best[list[q]] = 9; cnt = 0;
    for (let k = 0; k < m; k++) {
      const ax = X[k], ay = Y[k], dx = X[k + 1] - ax, dy = Y[k + 1] - ay, r = Math.max(wid[k], wid[k + 1]) + 1.6;
      let i0 = Math.floor(Math.min(ax, X[k + 1]) - r), i1 = Math.ceil(Math.max(ax, X[k + 1]) + r), j0 = Math.floor(Math.min(ay, Y[k + 1]) - r), j1 = Math.ceil(Math.max(ay, Y[k + 1]) + r);
      if (!wrapped) { i0 = Math.max(0, i0); j0 = Math.max(0, j0); i1 = Math.min(nx - 1, i1); j1 = Math.min(ny - 1, j1); }
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const ex = i + 0.5 - ax, ey = j + 0.5 - ay, z = Math.max(0, Math.min(1, (ex * dx + ey * dy) / (h * h))), d = Math.hypot(ex - z * dx, ey - z * dy) - wid[k] - z * (wid[k + 1] - wid[k]);
        if (d >= 0.5) continue;
        const c = cell(i, j);
        if (best[c] === 9) { if (cnt === list.length) { const g = a => { const b = new a.constructor(2 * a.length); b.set(a); return b; }; list = g(list); CXs = g(CXs); CYs = g(CYs); } CXs[cnt] = i + 0.5; CYs[cnt] = j + 0.5; list[cnt++] = c; } else if (d >= best[c]) continue;
        best[c] = d; seg[c] = k; at[c] = z;
      }
    }
  }
  world(); cover();
  function step() {
    time++; shape(time); world(); cover();
    const c = Math.cos(p.phi), s = Math.sin(p.phi), D = step.D || (step.D = []); D.length = 0;
    let M = 0, mx = 0, my = 0, ax = 0, ay = 0, qx = 0, qy = 0;
    for (let q = 0; q < cnt; q++) {
      const g = list[q], k = seg[g], z = at[g], w = Math.min(1, 0.5 - best[g]), P = sim.peek(g);
      const wr = an[k] - pa[k], dx = CXs[q] - X[k] - z * (X[k + 1] - X[k]), dy = CYs[q] - Y[k] - z * (Y[k + 1] - Y[k]);
      const bu = (1 - z) * (bx[k] - px[k]) + z * (bx[k + 1] - px[k + 1]), bv = (1 - z) * (by[k] - py[k]) + z * (by[k + 1] - py[k + 1]);
      const du = c * bu - s * bv - wr * dy, dv = s * bu + c * bv + wr * dx, a = P[1] - du, b = P[2] - dv;
      D.push(w, a, b); M += w; mx += w * CXs[q]; my += w * CYs[q]; ax += w * a; ay += w * b; qx += w * P[1]; qy += w * P[2];
    }
    mx /= M; my /= M; ax /= M; ay /= M; let I = 0, Lz = 0;
    for (let q = 0; q < cnt; q++) { const w = D[3 * q], rx = CXs[q] - mx, ry = CYs[q] - my; I += w * (rx * rx + ry * ry); Lz += w * (rx * (D[3 * q + 2] - ay) - ry * (D[3 * q + 1] - ax)); }
    om = Lz / I + api.pushT; ax += api.push[0]; ay += api.push[1];
    for (let q = 0; q < cnt; q++) { // the full correction goes in as a force, so the water leaves the step with the body's velocity
      const g = list[q], w = D[3 * q]; sim.gx[g] += w * (ax - om * (CYs[q] - my) - D[3 * q + 1]); sim.gy[g] += w * (ay + om * (CXs[q] - mx) - D[3 * q + 2]);
    }
    vx = qx / M + api.push[0]; vy = qy / M + api.push[1]; // velocity of the centre of mass
    api.mass = M; api.cx = mx; api.cy = my;
    const ox = p.x - mx, oy = p.y - my; p.x += ax - om * oy; p.y += ay + om * ox; p.phi += om;
  }
  function outline() { // closed curve around the body, world coordinates
    const l = [], r = []; world();
    for (let k = 0; k <= m; k++) { const a = Math.max(0, k - 1), b = Math.min(m, k + 1), dx = X[b] - X[a], dy = Y[b] - Y[a], q = Math.hypot(dx, dy) || 1; l.push(X[k] - dy / q * wid[k], Y[k] + dx / q * wid[k]); r.unshift(X[k] + dy / q * wid[k], Y[k] - dx / q * wid[k]); }
    return [l, r];
  }
  const api = { step, outline, p, X, Y, m, push: [0, 0], pushT: 0, mass: 0, cx: o.x, cy: o.y, get v() { return [vx, vy, om]; }, get time() { return time; } };
  return api;
}

/* Red-cell-like membranes in a channel that repeats in x. Massless: every point moves with the water, and pushes back with
 * springs along the membrane, resistance to bending away from the rest shape, and a fixed enclosed area. */
function createCells(sim, o) {
  'use strict';
  const { nx, ny } = sim, n = o.points, R = o.radius, m = o.at.length, N = n * m, S = createStencil(sim, N, true);
  const x = new Float64Array(N), y = new Float64Array(N), fx = new Float64Array(N), fy = new Float64Array(N), hard = new Float64Array(m).fill(1);
  // rest shape: section of a red blood cell (Evans & Fung, Microvasc. Res. 4 (1972)), points spaced evenly along the curve
  const F = a => { const c = Math.cos(a) ** 2; return [R * Math.cos(a), R * 0.5 * Math.sin(a) * (0.207 + 2.003 * c - 1.123 * c * c) * (o.plump || 1)]; };
  const fine = Array.from({ length: 4001 }, (_, k) => F(2 * Math.PI * k / 4000)), arc = [0];
  for (let k = 1; k < 4001; k++) arc.push(arc[k - 1] + Math.hypot(fine[k][0] - fine[k - 1][0], fine[k][1] - fine[k - 1][1]));
  const l0 = arc[4000] / n, rest = []; for (let k = 0, q = 0; k < n; k++) { while (arc[q] < k * l0) q++; rest.push(fine[q]); }
  const turn = (ax, ay, bx, by) => Math.atan2(ax * by - ay * bx, ax * bx + ay * by), th0 = new Float64Array(n); let A0 = 0;
  for (let k = 0; k < n; k++) { const a = rest[(k + n - 1) % n], b = rest[k], c = rest[(k + 1) % n]; th0[k] = turn(b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1]); A0 += 0.5 * (b[0] * c[1] - b[1] * c[0]); }
  o.at.forEach(([X, Y, a], q) => rest.forEach(([u, v], k) => { x[q * n + k] = X + u * Math.cos(a) - v * Math.sin(a); y[q * n + k] = Y + u * Math.sin(a) + v * Math.cos(a); }));
  const area = q => { let a = 0; for (let k = 0; k < n; k++) { const i = q * n + k, j = q * n + (k + 1) % n; a += 0.5 * (x[i] * y[j] - y[i] * x[j]); } return a; };
  const BW = Math.floor(nx / 3), BH = Math.ceil(ny / 3) + 1, bw = nx / BW, headB = new Int32Array(BW * BH), next = new Int32Array(N), r0 = 2.2; // bins for close pairs
  let age = 0, pairs = [], near = [];
  const bin = (X, Y) => { const i = Math.floor((((X % nx) + nx) % nx) / bw) % BW, j = Math.max(0, Math.min(BH - 1, Math.floor(Y / 3))); return j * BW + i; };
  function step() {
    fx.fill(0); fy.fill(0);
    for (let q = 0; q < m; q++) {
      const s = q * n, ks = o.ks * hard[q], kb = o.kb * hard[q], p = -o.ka * (area(q) / A0 - 1);
      for (let k = 0; k < n; k++) {
        const a = s + (k + n - 1) % n, b = s + k, c = s + (k + 1) % n, e1 = x[b] - x[a], e2 = y[b] - y[a], g1 = x[c] - x[b], g2 = y[c] - y[b], l1 = e1 * e1 + e2 * e2, l2 = g1 * g1 + g2 * g2, l = Math.sqrt(l2);
        const t = ks * (l / l0 - 1) / l; fx[b] += t * g1; fy[b] += t * g2; fx[c] -= t * g1; fy[c] -= t * g2;
        const w = kb * (turn(e1, e2, g1, g2) - th0[k]) / l0, ux = w * e2 / l1, uy = -w * e1 / l1, vx = w * g2 / l2, vy = -w * g1 / l2; // minus the gradient of the bending energy
        fx[a] += ux; fy[a] += uy; fx[c] += vx; fy[c] += vy; fx[b] -= ux + vx; fy[b] -= uy + vy;
        fx[b] += p * 0.5 * (y[c] - y[a]); fy[b] -= p * 0.5 * (x[c] - x[a]);
      }
    }
    // cells keep a small gap from each other and from the wall; candidates are searched every 8 steps with a margin
    if (age++ % 8 === 0) {
      pairs = []; near = []; headB.fill(-1); for (let i = 0; i < N; i++) { const b = bin(x[i], y[i]); next[i] = headB[b]; headB[b] = i; }
      for (let i = 0; i < N; i++) {
        const q = (i / n) | 0, bi = bin(x[i], y[i]), ci = bi % BW, cj = (bi / BW) | 0;
        for (let v = Math.max(0, cj - 1); v <= Math.min(BH - 1, cj + 1); v++) for (let u = -1; u < 2; u++) for (let j = headB[v * BW + (ci + u + BW) % BW]; j >= 0; j = next[j]) {
          if (j <= i || ((j / n) | 0) === q) continue;
          let dx = x[i] - x[j]; dx -= nx * Math.round(dx / nx); if (dx * dx + (y[i] - y[j]) ** 2 < 9) pairs.push(i, j);
        }
        if (o.wall(x[i], y[i])[0] < 3) near.push(i);
      }
    }
    for (let k = 0; k < pairs.length; k += 2) {
      const i = pairs[k], j = pairs[k + 1]; let dx = x[i] - x[j]; dx -= nx * Math.round(dx / nx); const dy = y[i] - y[j], d = Math.sqrt(dx * dx + dy * dy); if (d >= r0 || d < 1e-9) continue;
      const f = o.kr * (1 - d / r0) / d; fx[i] += f * dx; fy[i] += f * dy; fx[j] -= f * dx; fy[j] -= f * dy;
    }
    for (const i of near) { const w = o.wall(x[i], y[i]); if (w[0] < r0) { const f = 2 * o.kr * (1 - w[0] / r0); fx[i] += f * w[1]; fy[i] += f * w[2]; } }
    for (let i = 0; i < N; i++) { S.place(i, x[i], y[i]); S.spread(i, fx[i], fy[i]); }
  }
  // after the water has moved: every point goes along (uses the weights of the last step)
  function move() { for (let i = 0; i < N; i++) { x[i] += S.gather(i, sim.ux); y[i] += S.gather(i, sim.uy); } }
  return { x, y, n, m, N, hard, A0, area, step, move, centre(q) { let a = 0, b = 0; for (let k = 0; k < n; k++) { a += x[q * n + k]; b += y[q * n + k]; } return [a / n, b / n]; } };
}
if (typeof module !== 'undefined') module.exports = { ROMA, createStencil, createFlag, createSwimmer, createCells };
