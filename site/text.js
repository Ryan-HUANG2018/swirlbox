/* Chinese lives in the HTML and in the first slot of tr(); English lives here. */
var FLOW_EN = {
  site: 'Home page', code: 'Source code',
  name: 'Swirlbox', nLab: 'Lab', nSce: 'Advanced', nLev: 'Challenges', again: 'Start again', nAcc: 'Accuracy', hint: 'Press and drag to draw an obstacle',
  hShape: 'Ready-made shapes', pen: 'Pen', rub: 'Eraser', width: 'Width', angle: 'Angle', undo: 'Undo', clear: 'Clear',
  hFlow: 'Flow', speed: 'Speed', vVort: 'Vortices', vSpeed: 'Speed', vPress: 'Pressure', streaks: 'Tracers', pause: 'Pause',
  hMeter: 'Force on the shape', drag: 'Drag coefficient', lift: 'Lift coefficient', st: 'Shedding, St',
  meterNote: 'All coefficients use one fixed reference width (32 cells, the side of the square and the cylinder), so at the same flow speed a larger number means a larger force.',
  a1h: 'What the colours show', a1: 'The default view is vorticity: how fast the water spins on the spot. Orange turns anticlockwise, teal clockwise, and stronger colour spins faster. The alternating orange and teal swirls behind a cylinder are the Kármán vortex street.',
  a2h: 'How it is computed', a2: 'This is not a recording. Your device is solving two-dimensional incompressible flow with a lattice Boltzmann method on a 480 × 192 grid. Forces are the momentum the fluid hands over at the surface of the shape.',
  a3h: 'How far to trust it', a3: 'The same solver has been run on classic cases with published answers. What matched and what did not are both listed under <a href="#accuracy">Accuracy</a>. The tunnel has a floor and a ceiling, so drag coefficients here are higher than in open water.'
};

function FLOW_ACCURACY(tr, d) {
  const B = d.B, pct = v => (100 * v).toFixed(1) + '%';
  const last = a => a[a.length - 1], tdc = (v, ok, n) => `<td class="${ok ? 'in' : 'off'}">${v.toFixed(n)}</td>`, sci = v => '10<sup>' + Math.round(Math.log10(v)) + '</sup>';
  const over = f => last(f[2]) / f[1] - 1, heatMax = Math.max(...B.heat.map(h => h[3])), hv = B.heavy, lt = B.light, sw = B.swimmer;
  const sp = B.spin, rest = sp.runs[0], sheds = q => q.swing > 0.9 * q.before, kept = Math.max(...sp.runs.filter(sheds).map(q => q.a)).toFixed(1), gone = Math.min(...sp.runs.filter(q => !sheds(q)).map(q => q.a)).toFixed(1); // shedding that keeps its strength, or dies away
  const flagTable = (f, cap) => `<table><caption>${cap}</caption><thead><tr><th>${tr('量', 'Quantity')}</th><th>${tr('公开结果', 'Published')}</th>${f.res.map(n => `<th>${tr('旗长 ' + n + ' 格', n + ' cells per length')}</th>`).join('')}</tr></thead><tbody>${[[tr('单侧摆幅 / 旗长', 'Amplitude / length'), f.amp, 3], [tr('频率 St', 'Beat, St'), f.St, 2]].map(([n, [a, b, v], d]) => `<tr><td>${n}</td><td>${a.toFixed(d)}–${b.toFixed(d)}</td>${v.map(x => tdc(x, x >= a && x <= b, 3)).join('')}</tr>`).join('')}</tbody></table>`;
  return `<section class="lead"><h2>${tr('和公开答案逐项比过，没对上的也列在这里', 'Compared with published answers, item by item, including the ones that do not match')}</h2>
  <p>${tr(`圆柱绕流最细网格的 ${d.total} 项公开数值对上 ${d.fine} 项，其余 ${d.total - d.fine} 项离区间最多 ${pct(d.off)}。热对流和公开值最多差 ${pct(heatMax)}。旗子、鱼和会转的球没有全对上，见下面各栏。血细胞没找到能逐项对照的公开数值，仅作演示。`, `On the finest grid, the cylinder case matches ${d.fine} of ${d.total} published values and the other ${d.total - d.fine} lie within ${pct(d.off)} of the range. Rising heat differs from the published values by at most ${pct(heatMax)}. The flag, the fish and the spinning ball do not match in full; see their sections below. For the blood cells we found no published numbers to compare with item by item; they are a demonstration.`)}</p>
  <p>${tr('下面的结果都由这个网页里的求解器算出。公开结果是一个区间时，落在里面的用青色粗体，落在外面的用橙色。', 'Every result below comes from the solver in this page. Where the published result is a range, values inside it are bold teal and values outside are orange.')}</p></section>
  <section class="card"><h3>${tr('圆柱绕流', 'Flow past a cylinder')}</h3>
  <p>${tr('Schäfer 和 Turek 1996 年的标准算例：圆柱放在窄水道里，位置略微偏下。雷诺数 20 时水流稳定，100 时周期性脱涡。实验页的圆柱直径是 32 格，和这里的 30 格一列最接近。', 'The 1996 benchmark by Schäfer and Turek: a cylinder in a narrow channel, slightly below the middle. At Reynolds number 20 the flow is steady; at 100 it sheds vortices periodically. The cylinder in the lab is 32 cells wide, closest to the 30-cell column here.')}</p>
  <div class="two">${d.table(B.steady, tr('雷诺数 20，稳定', 'Reynolds number 20, steady'))}${d.table(B.periodic, tr('雷诺数 100，周期脱涡', 'Reynolds number 100, periodic shedding'))}</div>
  <p>${tr('最大升力系数这一项，FeatFlow 团队后来的细网格结果是 0.986，也略低于 1996 年的区间。', 'For the largest lift coefficient, the FeatFlow group later reported 0.986 on a fine grid, also slightly below the 1996 range.')}</p></section>
  <section class="card"><h3>${tr('在你的设备上现算一遍', 'Run it on your own device')}</h3>
  <p>${tr('上面的表是离线用双精度算好的。这里用实验页同样的单精度计算，网格较粗，所以会有几项落在区间外。', 'The tables above were computed offline in double precision. This runs in single precision, like the lab, on a coarser grid, so a few values will fall outside the range.')}</p>
  <div class="live"><button type="button" data-run="dfg-2d-1 20">${tr('算雷诺数 20', 'Run Reynolds 20')}</button><button type="button" data-run="dfg-2d-2 20">${tr('算雷诺数 100', 'Run Reynolds 100')}</button></div><div id="liveOut" aria-live="polite"></div></section>
  <section class="card"><div class="two"><div><h3>${tr('顶盖驱动方腔', 'Lid-driven cavity')}</h3>
  <p>${tr(`方盒子的顶盖匀速滑动，带着里面的水转。线是这里算的（每边 128 格），圆圈是 Ghia 等人 1982 年发表的数值。三个雷诺数里最大的偏差是顶盖速度的 ${pct(d.cav)}。`, `The lid of a square box slides at constant speed and drags the water round. Lines are computed here (128 cells per side); circles are the values published by Ghia and co-workers in 1982. The largest deviation over the three Reynolds numbers is ${pct(d.cav)} of the lid speed.`)}</p><svg class="plot" id="pCav" role="img" aria-label="${tr('方腔中线速度', 'Cavity centre-line velocity')}"></svg></div>
  <div><h3>${tr('泰勒-格林涡', 'Taylor–Green vortex')}</h3>
  <p>${tr(`这种涡的衰减有精确公式。网格每加密一倍，误差大约降到四分之一，实测收敛阶是 ${B.order.toFixed(2)}，和方法的理论值 2 一致。`, `The decay of this vortex has an exact formula. Each doubling of the grid cuts the error to about a quarter: the measured order is ${B.order.toFixed(2)}, in line with the theoretical value of 2.`)}</p><svg class="plot" id="pTg" role="img" aria-label="${tr('误差随网格变化', 'Error against grid size')}"></svg></div></div></section>
  <section class="card"><h3>${tr('飘动的旗子', 'Flapping flag')}</h3>
  <p>${tr(`旗子前端钉住，在均匀来流里摆动。公开结果取几篇论文的最小到最大值，单侧摆幅是从中线到最高点。重旗子还受顺流方向的重力，和公开结果对上了。轻旗子没对上：网格越密越接近，但最密的一档摆幅仍偏大 ${pct(over(lt.amp))}，频率偏高 ${pct(over(lt.St))}。`, `The flag is pinned at its front end and flaps in a uniform stream. The published column spans the values of several papers; amplitude is measured from the centre line to the highest point. The heavy flag, which also feels gravity along the stream, matches. The light flag does not: it gets closer as the grid is refined, but on the finest grid its amplitude is still ${pct(over(lt.amp))} too large and its frequency ${pct(over(lt.St))} too high.`)}</p>
  <div class="two">${flagTable(hv, tr('重旗子，雷诺数 200', 'Heavy flag, Reynolds number 200'))}${flagTable(lt, tr('轻旗子，雷诺数 1000', 'Light flag, Reynolds number 1000'))}</div></section>
  <section class="card"><div class="two"><div><h3>${tr('自己游的鱼', 'Swimming fish')}</h3>
  <p>${tr(`Kern 和 Koumoutsakos 2006 年的二维鳗形鱼：从静止开始摆尾，游十个周期。网格越密，速度越接近公开值，最密的一档还慢 ${pct(1 - last(sw.U[1]) / sw.U[0])}。进阶页里的鱼身长只有 80 格，所以比真正的解要慢。`, `The two-dimensional eel-like swimmer of Kern and Koumoutsakos (2006) starts from rest and beats its tail ten times. The finer the grid, the closer the speed gets to the published value; the finest one here is still ${pct(1 - last(sw.U[1]) / sw.U[0])} slow. The fish on the Advanced page is only 80 cells long, so it swims slower than the true solution.`)}</p>
  <table><thead><tr><th>${tr('量', 'Quantity')}</th><th>${tr('公开结果', 'Published')}</th>${sw.res.map(n => `<th>${tr('身长 ' + n + ' 格', n + ' cells per length')}</th>`).join('')}</tr></thead><tbody>
  <tr><td>${tr('每摆一次前进 / 身长', 'Advance per beat / length')}</td><td>${sw.U[0].toFixed(2)}</td>${sw.U[1].map(v => `<td>${v.toFixed(3)}</td>`).join('')}</tr>
  <tr><td>${tr('左右晃动速度', 'Sideways velocity')}</td><td>${sw.side[0].toFixed(2)}</td>${sw.side[1].map(v => `<td>${v.toFixed(3)}</td>`).join('')}</tr></tbody></table></div>
  <div><h3>${tr('冷热对流', 'Rising heat')}</h3>
  <p>${tr(`方盒子左边热、右边冷，de Vahl Davis 1983 年的标准算例，这里每边 128 格。加热强度 Ra 跨一千倍，传热倍数和两个最大速度最多差 ${pct(heatMax)}。`, `A square box, hot on the left and cold on the right: the 1983 benchmark of de Vahl Davis, here with 128 cells per side. Over a thousandfold range of heating, the heat transfer and both peak velocities differ by at most ${pct(heatMax)}.`)}</p>
  <table><thead><tr><th>Ra</th><th>${tr('Nu 公开', 'Nu published')}</th><th>${tr('这里', 'Here')}</th><th>${tr('最大竖直速度 公开', 'Peak vertical speed, published')}</th><th>${tr('这里', 'Here')}</th></tr></thead><tbody>${B.heat.map(h => `<tr><td>${sci(h[0])}</td><td>${h[1][0].toFixed(3)}</td><td>${h[2][0].toFixed(3)}</td><td>${h[1][2].toFixed(2)}</td><td>${h[2][2].toFixed(2)}</td></tr>`).join('')}</tbody></table></div></div></section>
  <section class="card"><div class="two"><div><h3>${tr('会转的球', 'Spinning ball')}</h3>
  <p>${tr(`Mittal 和 Kumar 2003 年算过雷诺数 200 的转动圆柱：转速到 ${sp.stop.toFixed(2)}，漩涡就不再脱落。这里转速 ${kept} 时还在脱，${gone} 时才停，偏高 ${pct(kept / sp.stop - 1)} 到 ${pct(gone / sp.stop - 1)}。圆柱不转时，频率偏高 ${pct(rest.St / sp.St - 1)}，阻力偏高 ${pct(rest.cd / sp.cd - 1)}。他们的外边界离圆柱 100 个直径，这里上下边界各离 12 个直径，每直径也只有 20 格。`, `Mittal and Kumar (2003) computed a turning cylinder at Reynolds number 200: at a spin of ${sp.stop.toFixed(2)} it stops shedding vortices. Here it still sheds at ${kept} and stops at ${gone}, which is ${pct(kept / sp.stop - 1)} to ${pct(gone / sp.stop - 1)} too high. Without spin the shedding frequency is ${pct(rest.St / sp.St - 1)} high and the drag ${pct(rest.cd / sp.cd - 1)} high. Their outer boundary is 100 diameters from the cylinder; here the upper and lower ones are 12 diameters away, and there are only 20 cells per diameter.`)}</p>
  <table><thead><tr><th>${tr('转速', 'Spin')}</th><th>${tr('漩涡，公开结果', 'Vortices, published')}</th><th>${tr('这里', 'Here')}</th><th>${tr('升力系数，这里', 'Lift coefficient, here')}</th></tr></thead><tbody>${sp.runs.map(q => { const p = q.a < sp.stop, h = sheds(q), w = v => (v ? tr('脱落', 'shed') : tr('停止', 'none')); return `<tr><td>${q.a.toFixed(1)}</td><td>${w(p)}</td><td class="${p === h ? 'in' : 'off'}">${w(h)}</td><td>${Math.abs(q.cl).toFixed(2)}</td></tr>`; }).join('')}</tbody></table>
  <p>${tr(`转动的壁面另外用两个同心圆筒检查过：内筒转、外筒不动，流速有精确公式。每边 128 格时误差 ${(100 * last(B.couette)[1]).toFixed(2)}%。`, `The turning wall was also checked between two concentric cylinders, the inner one turning, where the speed has an exact formula. With 128 cells per side the error is ${(100 * last(B.couette)[1]).toFixed(2)}%.`)}</p></div>
  <div><h3>${tr('倒着搅回去', 'Unstirring')}</h3>
  <p>${tr(`流动慢到惯性可以忽略时，小棒沿原路退回，每一滴墨都应该回到出发点。这叫运动学可逆，G. I. Taylor 在教学片里演示过。这里替你搅一圈再倒回去，蜂蜜里有 ${pct(B.unstir[0][2])} 的墨点回到 3 格以内，剩下的误差来自没有完全去掉的惯性、网格和计算里液体的微小可压缩性。清水有惯性，墨回不来。`, `When a flow is so slow that inertia can be ignored, taking the rod back along its path should return every drop of ink to its start. This is kinematic reversibility, shown by G. I. Taylor in a teaching film. After one round of stirring and unstirring here, ${pct(B.unstir[0][2])} of the ink in honey is back within 3 cells. The rest is lost to what little inertia remains, to the grid and to the slight compressibility of the computed liquid. Water has inertia, and there the ink does not return.`)}</p>
  <table><thead><tr><th>${tr('液体', 'Liquid')}</th><th>${tr('雷诺数', 'Reynolds number')}</th><th>${tr('搅完还在原位', 'In place after stirring')}</th><th>${tr('倒回后在原位', 'In place after unstirring')}</th></tr></thead><tbody>${B.unstir.map((u, i) => `<tr><td>${[tr('蜂蜜', 'Honey'), tr('糖浆', 'Syrup'), tr('清水', 'Water')][i]}</td><td>${u[0]}</td><td>${pct(u[1])}</td><td>${pct(u[2])}</td></tr>`).join('')}</tbody></table></div></div></section>
  <section class="card"><div class="two"><div><h3>${tr('什么时候别信它', 'When not to trust it')}</h3><ul>
  <li>${tr('这里始终是二维。真实的圆柱绕流在雷诺数大约 190 以上会变成三维，那之后的数值只能当趋势看。', 'It is always two-dimensional. Real flow past a cylinder turns three-dimensional above a Reynolds number of about 190. Beyond that, read the numbers as trends only.')}</li>
  <li>${tr('比两三格还薄的形状分辨不清，力会偏。', 'Shapes thinner than two or three cells are poorly resolved and their forces are off.')}</li>
  <li>${tr('水槽有上下边界，形状越大挤得越厉害，阻力系数也越高，不能和开阔水域的数据直接比。', 'The tunnel has a floor and a ceiling. Larger shapes squeeze the flow more and raise the drag coefficient, so do not compare directly with open-water data.')}</li>
  <li>${tr('血细胞只作演示：真实红细胞是三维的，里面的液体比血浆黏，周围流动也慢得多。这里的膜参数是为了看清变形而选的，不对应某个病人或某种病。', 'The blood cells are a demonstration. Real red cells are three-dimensional, hold a fluid thicker than plasma and move in much slower flow. The membrane settings here were chosen to make the deformation visible; they do not stand for any patient or disease.')}</li>
  <li>${tr('没有湍流模型，也没有自由水面，不能用来做工程设计。', 'There is no turbulence model and no free surface. Do not use it for engineering design.')}</li></ul></div>
  <div><h3>${tr('方法和出处', 'Method and sources')}</h3><ul class="refs">
  <li>${tr('不可压缩平衡态', 'Incompressible equilibrium')}: He &amp; Luo, J. Stat. Phys. 88 (1997)</li>
  <li>${tr('多松弛碰撞', 'Multiple relaxation rates')}: Lallemand &amp; Luo, Phys. Rev. E 61 (2000)</li>
  <li>${tr('曲面壁面插值反弹', 'Interpolated bounce-back')}: Bouzidi, Firdaouss &amp; Lallemand, Phys. Fluids 13 (2001)</li>
  <li>${tr('压力出口', 'Pressure outlet')}: Ginzburg, Verhaeghe &amp; d’Humières, Commun. Comput. Phys. 3 (2008)</li>
  <li>${tr('动量交换求力', 'Momentum-exchange force')}: Mei, Yu, Shyy &amp; Luo, Phys. Rev. E 65 (2002)</li>
  <li>${tr('体积力', 'Body force')}: Guo, Zheng &amp; Shi, Phys. Rev. E 65 (2002)</li>
  <li>${tr('浸没边界', 'Immersed boundary')}: Peskin, Acta Numerica 11 (2002); Roma, Peskin &amp; Berger, J. Comput. Phys. 153 (1999)</li>
  <li>${tr('直接力法', 'Direct forcing')}: Uhlmann, J. Comput. Phys. 209 (2005)</li>
  <li>${tr('旗子模型', 'Flag model')}: Huang, Shin &amp; Sung, J. Comput. Phys. 226 (2007)</li>
  <li>${tr('旗子长度约束', 'Fixed-length constraint')}: Ryckaert, Ciccotti &amp; Berendsen, J. Comput. Phys. 23 (1977)</li>
  <li>${tr('旗子对比数据', 'Flag data')}: Goza &amp; Colonius, arXiv:1610.01115, ${tr('表 1、表 2', 'Tables 1 and 2')}</li>
  <li>${tr('自由游动的算法', 'Free swimming')}: Shirgaonkar, MacIver &amp; Patankar, J. Comput. Phys. 228 (2009)</li>
  <li>${tr('鱼的算例', 'Swimmer benchmark')}: Kern &amp; Koumoutsakos, J. Exp. Biol. 209 (2006)</li>
  <li>${tr('转动的圆柱', 'Turning cylinder')}: Mittal &amp; Kumar, J. Fluid Mech. 476 (2003)</li>
  <li>${tr('倒着搅的演示', 'Unstirring demonstration')}: G. I. Taylor, Low Reynolds Number Flows, National Committee for Fluid Mechanics Films</li>
  <li>${tr('红细胞外形', 'Red cell shape')}: Evans &amp; Fung, Microvasc. Res. 4 (1972)</li>
  <li>${tr('红细胞膜模型', 'Red cell membrane')}: Tsubota, Wada &amp; Yamaguchi, J. Biomech. Sci. Eng. 1 (2006)</li>
  <li>${tr('温度格子', 'Temperature lattice')}: Guo, Shi &amp; Zheng, Int. J. Numer. Meth. Fluids 39 (2002)</li>
  <li>${tr('热对流数据', 'Heat benchmark')}: de Vahl Davis, Int. J. Numer. Meth. Fluids 3 (1983), ${tr('数值转引自', 'values as quoted in')} arXiv:1412.2866</li>
  <li>${tr('圆柱算例', 'Cylinder benchmark')}: Schäfer &amp; Turek, Benchmark Computations of Laminar Flow Around a Cylinder (1996)</li>
  <li>${tr('圆柱细网格升力', 'Fine-grid cylinder lift')}: FeatFlow, DFG benchmark 2D-2 (Re = 100), ${tr('网页', 'web page')}</li>
  <li>${tr('方腔数据', 'Cavity data')}: Ghia, Ghia &amp; Shin, J. Comput. Phys. 48 (1982)</li>
  <li>${tr('圆柱尾流三维化', 'Three-dimensional cylinder wakes')}: Williamson, Annu. Rev. Fluid Mech. 28 (1996)</li></ul></div></div></section>`;
}
