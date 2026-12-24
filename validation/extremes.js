// node extremes.js [part of 3] : drives every scene to the ends of its sliders, with a wild finger, and reports anything that blows up
const create = require('../site/scenes.js')(require('../site/solver.js'), require('../site/kernel.js'));
const F = { count: 1, gap: 0.4, Re: 200, bend: 0.001, mass: 0.5, post: false }, E = { count: 1, pace: 1, nu: 0.0013 }, C = { count: 22, gap: 40, hard: 0 }, H = { mode: 'bottom', Ra: 1e6, brush: 'hot' };
const runs = [];
for (const Re of [50, 400]) for (const bend of [1e-4, 3e-2]) for (const mass of [0.1, 2]) runs.push(['flags', { ...F, Re, bend, mass, count: 2, gap: 0.15, post: Re > 100 }]);
for (const Re of [50, 400]) runs.push(['flags', { ...F, Re, count: 2, gap: 1, post: true }]);
for (const nu of [0.0013, 0.1]) for (const pace of [0.5, 1.2]) runs.push(['fish', { ...E, nu, pace, count: 3 }]);
for (const gap of [20, 80]) for (const hard of [0, 1]) runs.push(['cells', { ...C, gap, hard, count: 26 }]);
runs.push(['cells', { ...C, count: 0 }]);
for (const mode of ['bottom', 'side', 'hand']) for (const Ra of [1e4, 1e7]) runs.push(['heat', { ...H, mode, Ra, brush: Ra > 1e5 ? 'cold' : 'hot' }]);
for (const Re of [0.05, 2, 60]) runs.push(['unmix', { Re, ink: Re > 1 ? 'drops' : 'face' }]);
for (const Re of [40, 200]) for (const spin of [-3, 0, 3]) runs.push(['ball', { Re, spin }]);
const part = +(process.argv[2] || 0), of = process.argv[2] ? 3 : 1;
runs.forEach(([n, p], k) => {
  if (k % of !== part) return; const s = create.load(n, p); let ok = true, x = s.nx / 2, y = s.ny / 2, worst = 0;
  for (let q = 0; q < 400 && ok; q++) { // finger down in bursts, jumping up to 30 cells per frame
    const a = 30 * Math.sin(q * 1.3), b = 25 * Math.cos(q * 0.9), on = q % 60 > 25; x = Math.max(2, Math.min(s.nx - 2, x + a)); y = Math.max(2, Math.min(s.ny - 2, y + b));
    if (s.act && q === 250) s.act('back'); // unstir half way
    if (on || q % 60 === 0) s.touch(x, y, a / 20, b / 20, on); ok = s.run(20); const u = s.sim; for (let c = 1; c < u.ux.length; c += 37) worst = Math.max(worst, Math.abs(u.ux[c]));
  }
  console.log(ok && worst < 0.5 ? 'ok  ' : 'BAD ', n, JSON.stringify(p), 'max |u|', worst.toFixed(3), JSON.stringify(s.stats().rows.map(v => (v === null ? null : +v.toFixed(3)))));
});
