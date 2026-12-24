// node unstir.js : stirs the ink for one round, unstirs it, and writes how much came back -> results/unstir_<Re>.json
// The rod and the round are the ones behind the page's own buttons. In an ideal flow without inertia everything would return.
const fs = require('fs'), path = require('path'), create = require('../site/scenes.js')(require('../site/solver.js'), require('../site/kernel.js'));
for (const Re of process.argv[2] ? [+process.argv[2]] : [0.05, 2, 60]) {
  const s = create.load('unmix', { Re, ink: 'face' }), at = () => s.draw().rod.slice(0, 2).join(); s.act('stir');
  let was = ''; for (let k = 0; k < 2000 && was !== at(); k++) { was = at(); s.run(200); }
  const messed = s.stats().rows, half = s.sim.step; s.act('back'); while (s.stats().phase !== 'done') s.run(200);
  const [home, far] = s.stats().rows, r = { Re, steps: s.sim.step, half, stirred: { home: messed[0], far: messed[1] }, back: { home, far } };
  fs.writeFileSync(path.join(__dirname, 'results', `unstir_${Re}.json`), JSON.stringify(r)); console.log(JSON.stringify(r));
}
