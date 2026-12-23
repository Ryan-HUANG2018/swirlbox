// node levels.js <level|free> <design> : plays a level without the page, for calibration and regression
const { createLab, createLevels } = require('../site/lab.js');
const lab = createLab(require('../site/solver.js'), require('../site/kernel.js')), S = lab.shapes;
const st = (p, r, ...q) => { for (let i = 0; i + 3 < q.length; i += 2) S.stroke(p, q[i], q[i + 1], q[i + 2], q[i + 3], r); };
const DESIGNS = {
  drag: {
    none: () => {}, tail: p => S.poly(p, [[146, 80], [146, 112], [200, 96]]),
    nose: p => { S.poly(p, [[114, 80], [114, 112], [98, 104], [92, 96], [98, 88]]); },
    fish: p => { S.poly(p, [[146, 80], [146, 112], [190, 96]]); S.poly(p, [[114, 80], [114, 112], [102, 106], [95, 96], [102, 86]]); },
    longnose: p => { S.poly(p, [[146, 80], [146, 112], [170, 96]]); S.poly(p, [[114, 80], [114, 112], [98, 107], [86, 96], [98, 85]]); },
    kite: p => { S.poly(p, [[146, 80], [146, 112], [186, 96]]); S.poly(p, [[114, 80], [114, 112], [104, 111], [92, 104], [86, 96], [92, 88], [104, 81]]); },
    fair: p => { S.poly(p, [[146, 80], [146, 112], [165, 107], [186, 96], [165, 85]]); S.poly(p, [[114, 80], [114, 112], [100, 106], [90, 96], [100, 86]]); },
    slim: p => { S.poly(p, [[146, 80], [146, 112], [178, 96]]); S.poly(p, [[114, 80], [114, 112], [74, 96]]); },
    wall: p => st(p, 4, 100, 70, 100, 122)
  },
  calm: { none: () => {}, plate40: p => st(p, 2, 146, 96, 190, 96), plate80: p => st(p, 2, 146, 96, 236, 96), detached: p => st(p, 2.5, 200, 96, 260, 96), blob: p => S.poly(p, [[140, 82], [140, 110], [165, 96]]) },
  lift: {
    wing5: p => S.poly(p, S.outline('wing', 150, 96, 100, 5)), wing10: p => S.poly(p, S.outline('wing', 150, 96, 100, 10)), wing0: p => S.poly(p, S.outline('wing', 150, 96, 100, 0)),
    plate6: p => S.poly(p, S.outline('plate', 150, 96, 100, 6)), plate10: p => S.poly(p, S.outline('plate', 150, 96, 100, 10)), plate20: p => S.poly(p, S.outline('plate', 150, 96, 80, 20)),
    long8: p => S.poly(p, S.outline('plate', 150, 96, 118, 8)), long11: p => S.poly(p, S.outline('plate', 150, 96, 118, 11)),
    camber: p => st(p, 1.6, 92, 90, 110, 99, 130, 103, 150, 102, 170, 97, 190, 89, 208, 80),
    arc: p => st(p, 2, 100, 92, 115, 100, 130, 104, 145, 104, 165, 99, 180, 92, 200, 82), circle: p => S.poly(p, S.outline('circle', 150, 96, 32, 0))
  },
  post: {
    none: () => {}, ramp: p => st(p, 3, 90, 74, 160, 84, 230, 108, 320, 122), duct: p => { st(p, 2, 80, 72, 150, 82, 230, 106, 325, 116); st(p, 2, 90, 118, 150, 128, 230, 145, 270, 146); },
    low: p => st(p, 3, 110, 60, 180, 80, 260, 104, 320, 112), blob: p => S.poly(p, S.outline('circle', 180, 78, 38, 0)), scoop: p => st(p, 3, 150, 52, 200, 66, 250, 92, 290, 112, 330, 118), late: p => st(p, 3, 215, 62, 250, 78, 285, 102, 328, 114),
    wingup: p => { S.poly(p, S.outline('plate', 230, 86, 110, 22)); }, two: p => { st(p, 3, 150, 60, 215, 84, 265, 108, 328, 116); st(p, 2.5, 235, 128, 275, 142, 325, 146); }, flap: p => st(p, 3, 200, 80, 250, 98, 325, 112), bar: p => st(p, 3, 250, 50, 325, 114)
  },
  free: { circle: p => S.poly(p, S.outline('circle', 120, 96, 32, 0)), square: p => S.poly(p, S.outline('square', 120, 96, 48, 45)), stripes: p => { for (let k = 0; k < 4; k++) st(p, 2, 100 + 30 * k, 50 + 20 * k, 110 + 30 * k, 90 + 20 * k); } }
};
const [, , lv, ds, re] = process.argv;
for (const d of ds ? [ds] : Object.keys(DESIGNS[lv])) {
  const p = lab.load(lv === 'free' ? null : lv); if (re) lab.setRe(+re); DESIGNS[lv][d](p); lab.setPhi(p);
  let ok = true; while (!lab.stats().done && ok) ok = lab.run(200);
  const s = lab.stats(); console.log(lv, d, ok ? '' : 'BLEW UP', 'ink', s.ink.toFixed(0), 'cd', s.cd.toFixed(3), 'cl', s.cl.toFixed(3), 'rms', s.rms.toFixed(4), 'L/D', (s.cl / s.cd).toFixed(2), 'St', s.St.toFixed(3), 'hit', s.hit + '/' + s.sent, lv === 'free' ? '' : JSON.stringify(createLevels().score(lv, s)));
}
