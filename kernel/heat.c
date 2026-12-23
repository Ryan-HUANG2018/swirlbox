/* One pull-and-collide sweep for temperature on a D2Q5 lattice (weights 1/3, 1/6), carried by the velocity of the flow solver.
 * Two relaxation rates: wo sets the diffusivity, we is chosen from the usual product rule for robustness. */
#include "types.h"
__attribute__((export_name("heat")))
void heat(const REAL *a, REAL *b, REAL *t, const REAL *ux, const REAL *uy, const INT *mask, int nx, int ny, REAL wo_, REAL we_) {
  const V wo = wo_ - (V){0}, we = we_ - (V){0};
  const int s = nx + 2, n = s * (ny + 2);
  for (int j = 1; j <= ny; j++) for (int i = 1; i <= nx; i += L) {
    const int c = j * s + i; const M ms = (M) * (const MU *)(mask + c);
    V g0 = LD(a + c), g1 = LD(a + n + c - 1), g2 = LD(a + 2 * n + c - s), g3 = LD(a + 3 * n + c + 1), g4 = LD(a + 4 * n + c + s);
    V T = g0 + g1 + g2 + g3 + g4, u = LD(ux + c), v = LD(uy + c);
    ST(t + c, T);
    const V q = T * C(1. / 6);
    V p = C(.5) * (g1 + g3), m = C(.5) * (g1 - g3);
    p = p - we * (p - q); m = m - wo * (m - C(.5) * T * u);
    ST(b + n + c, p + m); ST(b + 3 * n + c, p - m);
    p = C(.5) * (g2 + g4); m = C(.5) * (g2 - g4);
    p = p - we * (p - q); m = m - wo * (m - C(.5) * T * v);
    ST(b + 2 * n + c, p + m); ST(b + 4 * n + c, p - m);
    ST(b + c, g0 - we * (g0 - T * C(1. / 3)));
  }
}
