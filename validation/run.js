// node run.js <case> <resolution> [single]  -> results/<case>_<res>[_f32].json
const fs = require('fs'), path = require('path');
const [, , name, res, single] = process.argv;
const c = require('../site/cases.js')(name, +res, require('../site/solver.js'), require('../site/kernel.js'), single === 'single');
const t = Date.now(); while (c.advance(2000) < 1);
const r = { case: name, precision: single === 'single' ? 'f32' : 'f64', wasm: c.s.usesWasm, seconds: (Date.now() - t) / 1000, ...c.result() };
fs.mkdirSync(path.join(__dirname, 'results'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'results', `${name}_${res}${single ? '_f32' : ''}.json`), JSON.stringify(r));
const { y, u, ...show } = r; console.log(JSON.stringify(show));
