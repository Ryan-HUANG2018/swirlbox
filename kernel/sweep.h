#ifdef FORCED
__attribute__((export_name("sweepForced")))
void sweepForced(const REAL *gx, const REAL *gy,
#else
__attribute__((export_name("sweep")))
void sweep(
#endif
           const REAL *a, REAL *b, REAL *rho, REAL *ux, REAL *uy, const INT *mask,
           const REAL *wp, const REAL *wm, int nx, int ny, REAL kb) {
  const V keep = kb - (V){0}; /* 1 - relaxation rate of the trace (bulk viscosity) */
  const int s = nx + 2, n = s * (ny + 2);
  const REAL *a1 = a + n, *a2 = a + 2 * n, *a3 = a + 3 * n, *a4 = a + 4 * n, *a5 = a + 5 * n, *a6 = a + 6 * n, *a7 = a + 7 * n, *a8 = a + 8 * n;
  REAL *b1 = b + n, *b2 = b + 2 * n, *b3 = b + 3 * n, *b4 = b + 4 * n, *b5 = b + 5 * n, *b6 = b + 6 * n, *b7 = b + 7 * n, *b8 = b + 8 * n;
  for (int j = 1; j <= ny; j++) {
    for (int i = 1; i <= nx; i += L) { /* nx must be a multiple of L */
      const int c = j * s + i;
      const M ms = (M) * (const MU *)(mask + c);
      V f0 = LD(a + c), f1 = LD(a1 + c - 1), f2 = LD(a2 + c - s), f3 = LD(a3 + c + 1), f4 = LD(a4 + c + s),
        f5 = LD(a5 + c - 1 - s), f6 = LD(a6 + c + 1 - s), f7 = LD(a7 + c + 1 + s), f8 = LD(a8 + c - 1 + s);
      V r = f0 + f1 + f2 + f3 + f4 + f5 + f6 + f7 + f8;
      V u = f1 + f5 + f8 - f3 - f6 - f7, v = f2 + f5 + f6 - f4 - f7 - f8;
#ifdef FORCED /* Guo, Zheng & Shi (2002): half the force enters the velocity, the rest the collision */
      const V X = LD(gx + c), Y = LD(gy + c); u += C(.5) * X; v += C(.5) * Y;
#endif
      ST(rho + c, r); ST(ux + c, u); ST(uy + c, v);
      /* second moments of the non-equilibrium part: difference N, shear P, trace T */
      const V o = C(1.) - LD(wp + i), m = LD(wm + c), u2 = u * u, v2 = v * v, a13 = f1 + f3, a24 = f2 + f4, d57 = f5 + f7, d68 = f6 + f8;
      V N = o * (a13 - a24 - (u2 - v2)) * C(.25), P = o * (d57 - d68 - u * v) * C(.25);
      V T = keep * (a13 + a24 + C(2.) * (d57 + d68) - (r * C(2. / 3) + u2 + v2));
#ifdef FORCED
      const V h = C(.5) + C(.5) * o, hm = C(1.) - C(.5) * m;
      N += h * (u * X - v * Y) * C(.5); P += h * (u * Y + v * X) * C(.25); T += (C(1.) + keep) * (u * X + v * Y);
#define ODD(w, f) t += hm * C(w) * (f)
#else
#define ODD(w, f)
#endif
      const V z = r - C(1.5) * (u2 + v2), d = u + v, e = v - u, T12 = T * C(1. / 12);
      V q, t;
      ST(b + c, z * C(4. / 9) - T * C(2. / 3));
      q = (z + C(4.5) * u2) * C(1. / 9) + T12 + N; t = C(.5) * (f1 - f3); t = t - m * (t - u * C(1. / 3)); ODD(1. / 3, X);
      ST(b1 + c, q + t); ST(b3 + c, q - t);
      q = (z + C(4.5) * v2) * C(1. / 9) + T12 - N; t = C(.5) * (f2 - f4); t = t - m * (t - v * C(1. / 3)); ODD(1. / 3, Y);
      ST(b2 + c, q + t); ST(b4 + c, q - t);
      q = (z + C(4.5) * d * d) * C(1. / 36) + T12 + P; t = C(.5) * (f5 - f7); t = t - m * (t - d * C(1. / 12)); ODD(1. / 12, X + Y);
      ST(b5 + c, q + t); ST(b7 + c, q - t);
      q = (z + C(4.5) * e * e) * C(1. / 36) + T12 - P; t = C(.5) * (f6 - f8); t = t - m * (t - e * C(1. / 12)); ODD(1. / 12, Y - X);
      ST(b6 + c, q + t); ST(b8 + c, q - t);
    }
  }
}
#undef ODD
