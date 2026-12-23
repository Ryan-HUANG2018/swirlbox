# Swirlbox 漩涡盒

浏览器里的二维流体求解器和互动页面，原名“流体实验室”。

AI 录入信息：2026-12-23；平台=claude.ai Claude Code 云会话（经项目线程）；Agent=Claude Code；模型=未记录（运行平台不允许在仓库文件里写模型标识）；审核=用户尚未审核。
2026-12-23 同日追加（同一平台、Agent、模型）：进阶页的旗子、鱼、血细胞、冷热对流和相应的对比算例；审核=另一个 Agent 独立复核，用户尚未审核。

- `site/`：网页本体。`solver.js` 求解器，`bodies.js` 会动会变形的物体（浸没边界、旗子、鱼、细胞），`scenes.js` 进阶页的四个场景，`lab.js` 水槽、形状和关卡，`cases.js` 对比算例，`app.js` 界面，`text.js` 英文文案和“准不准”页，`kernel.js` 由 `kernel/build.sh` 生成，`bench.js` 由 `validation/collect.js` 生成。
- `kernel/`：内层循环的 C 源码和构建脚本（clang + wasm-ld）。
- `validation/`：`node run.js dfg-2d-2 40` 跑一个算例；`node collect.js` 汇总到网页；`node levels.js drag fish` 不开网页试玩一个关卡；`node scenes.js fish 8000` 不开网页跑一个场景；`node extremes.js` 把主要滑块推到两头、手指乱划，看有没有算崩。`results/` 是双精度原始结果。

方法全部来自公开文献，出处见 `solver.js` 和 `bodies.js` 开头。
参考值：Schäfer & Turek 1996 表 3、表 4；Ghia 等 1982 表 I（方腔数值经他人整理的公开表格转录，未对照原文 PDF）；最大升力系数的细网格值 0.986 来自 FeatFlow 网站 “DFG benchmark 2D-2 (Re=100)” 页（最密一级 0.9859）。
旗子：Goza & Colonius arXiv:1610.01115 表 1、表 2；鱼：Kern & Koumoutsakos 2006 二维算例；热对流：de Vahl Davis 1983，数值转引自 arXiv:1412.2866 表 2，未对照原文。血细胞没有找到可逐项对照的数值，只作演示。
旗子、鱼、热对流三组参考值由网页读取工具从 PDF 摘出，未逐页对照原文排版。
