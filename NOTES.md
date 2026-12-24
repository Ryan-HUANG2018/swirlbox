# 开发说明

原名“流体实验室”（flow lab），2026-12-23 改为 Swirlbox 漩涡盒。

AI 录入信息：2026-12-23；平台=claude.ai Claude Code 云会话；Agent=Claude Code；模型=未记录；内容=求解器、网页、进阶页四个场景、对比算例、说明和部署；审核=另一个 Agent 独立复核三轮，尚无作者逐行审核代码的记录。

## 文件和命令

- `site/`：网页本体。`solver.js` 求解器，`bodies.js` 会动会变形的物体（浸没边界、旗子、鱼、细胞），`scenes.js` 进阶页的六个场景，`lab.js` 水槽、形状和关卡，`cases.js` 对比算例，`app.js` 界面，`text.js` 英文文案和“准不准”页，`kernel.js` 由 `kernel/build.sh` 生成，`bench.js` 由 `validation/collect.js` 生成。
- `kernel/`：内层循环的 C 源码和构建脚本（clang + wasm-ld）。
- `validation/`：`node run.js dfg-2d-2 40` 跑一个算例；`node collect.js` 汇总到网页；`node levels.js drag fish` 不开网页试玩一个关卡；`node scenes.js fish 8000` 不开网页跑一个场景；`node unstir.js` 搅一圈再倒着搅回去，记下多少墨点回到原位；`node extremes.js` 把主要滑块推到两头、手指乱划，看有没有算崩。`results/` 是双精度原始结果。
- `.github/workflows/pages.yml`：`main` 上的 `site/` 一有改动，就自动更新公开网页。

## 参考值出处

方法全部来自公开文献，出处见 `solver.js` 和 `bodies.js` 开头。
参考值：Schäfer & Turek 1996 表 3、表 4；Ghia 等 1982 表 I（方腔数值经他人整理的公开表格转录，未对照原文 PDF）；最大升力系数的细网格值 0.986 来自 FeatFlow 网站 “DFG benchmark 2D-2 (Re=100)” 页（最密一级 0.9859）。
旗子：Goza & Colonius arXiv:1610.01115 表 1、表 2；鱼：Kern & Koumoutsakos 2006 二维算例；热对流：de Vahl Davis 1983，数值转引自 arXiv:1412.2866 表 2，未对照原文。血细胞没有找到可逐项对照的数值，只作演示。
转动的圆柱：Mittal & Kumar 2003（J. Fluid Mech. 476）摘要、4.1.3 和 4.1.4 节正文里的数值，由网页读取工具从 PDF 摘出。转动壁面另和同心圆筒的精确解比过。倒着搅的演示出自 G. I. Taylor 的教学片 Low Reynolds Number Flows；理想情况（没有惯性）下墨点应全部回到原位，这是理论结论，不是引用的数值。
旗子、鱼、热对流三组参考值由网页读取工具从 PDF 摘出，未逐页对照原文排版。
