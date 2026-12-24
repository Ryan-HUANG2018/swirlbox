// node scenes.js <flags|fish|cells|heat|unmix|ball> <steps> '<json params>' : runs a scene without the page
const create = require('../site/scenes.js')(require('../site/solver.js'), require('../site/kernel.js'));
const DEF = { flags: { count: 1, gap: 0.4, Re: 200, bend: 0.001, mass: 0.5, post: false }, fish: { count: 1, pace: 1, nu: 0.0013 }, cells: { count: 22, gap: 40, hard: 0 }, heat: { Ra: 1e6, mode: 'bottom', brush: 'hot' }, unmix: { Re: 0.05, ink: 'face' }, ball: { Re: 100, spin: 1 } };
const [, , name, steps, par] = process.argv, s = create.load(name, { ...DEF[name], ...JSON.parse(par || '{}') });
const t = Date.now(), n = +steps; let ok = true;
if (s.act) s.act('stir');
for (let k = 0; k < 8 && ok; k++) { if (name === 'fish' && k === 2) s.touch(60, 40, 0, 0, true); if (name === 'fish') s.touch(0, 0, 0, 0, false); ok = s.run(Math.round(n / 160) * 20); const q = s.stats(); console.log(k, ok ? '' : 'BLEW UP', JSON.stringify(q.rows.map(v => (v === null ? null : +v.toFixed(4)))), q.worst !== undefined ? 'area err ' + q.worst.toFixed(4) : '', name === 'fish' ? s.draw().fish.map(f => f[0].slice(0, 2).join(',')).join(' ') : ''); }
console.log(((Date.now() - t) / s.sim.step).toFixed(3), 'ms per step');
