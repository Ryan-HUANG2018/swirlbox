/* One pull-and-collide sweep (D2Q9, incompressible equilibrium, multiple relaxation rates), same arithmetic as sweep() in solver.js.
 * REAL is float or double. Pointers are byte offsets into the shared WebAssembly memory.
 * mask holds all-ones bits for fluid and zero for solid cells, so solid cells stay exactly zero.
 * Build: see build.sh. */
#include "types.h"
#include "sweep.h"
#define FORCED
#include "sweep.h"
