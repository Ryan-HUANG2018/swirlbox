/* REAL is float or double (build with -DDOUBLE). */
#ifndef TYPES_H
#define TYPES_H
#ifdef DOUBLE
typedef double REAL; typedef long long INT; enum { L = 2 };
#else
typedef float REAL; typedef int INT; enum { L = 4 };
#endif
typedef REAL V __attribute__((vector_size(16)));
typedef REAL U __attribute__((vector_size(16), aligned(sizeof(REAL))));
typedef INT M __attribute__((vector_size(16)));
typedef INT MU __attribute__((vector_size(16), aligned(sizeof(REAL))));
#define LD(p) ((V) * (const U *)(p))
#define ST(p, v) (*(U *)(p) = (U)((M)(v) & ms))
#define C(x) ((REAL)(x))
#endif
