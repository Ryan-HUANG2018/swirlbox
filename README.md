# Swirlbox 漩涡盒

Interactive fluid dynamics in your browser: **https://ryan-huang2018.github.io/swirlbox/**

![Two flags flapping side by side in a stream](site/preview.jpg)

Draw an obstacle and watch the vortices form. Pull a flapping flag, feed a swimming fish, squeeze blood cells through a narrow throat, paint heat into still fluid, unstir a mess of ink in honey, or spin a ball and see which way it is pushed. Nothing is pre-recorded: your own device solves the two-dimensional flow with a lattice Boltzmann method. The page is in Chinese and English.

It is meant for teaching and for curious people of any age. It is not an engineering tool.

**How accurate is it?** The Accuracy page compares the solver with published results item by item, including the ones that do not match. The raw numbers are in `validation/results/`. For the blood cells no published numbers were found to compare with, so they are only a demonstration.

**Run it yourself.** Serve the `site/` folder with any static web server, for example `python3 -m http.server -d site`, then open http://localhost:8000. There is nothing to install or build. The validation cases need Node.js: `cd validation && node run.js dfg-2d-1 20`.

The code was written with AI assistance (Claude Code). File guide and reference sources: [NOTES.md](NOTES.md) (in Chinese).

By [Qiuxiang (Ryan) Huang](https://ryan-huang2018.github.io/).

## 中文

在浏览器里玩流体：画一个障碍物，看漩涡怎么甩出来；拉一把飘动的旗子，喂一条自己游的鱼，让血细胞挤过窄口，用手指涂热涂冷，把蜂蜜里搅乱的墨倒着搅回去，或者拨转一个球，看它被推向哪边。画面不是录好的，是你的设备用格子玻尔兹曼方法现场算出来的二维流动。

适合教学演示和各个年龄对流体好奇的人，不能用来做工程设计。“准不准”页把结果和公开发表的数值逐项对照，没对上的也列出来。原始数值在 `validation/results/`。血细胞没有找到能对照的公开数值，只作演示。

想在自己电脑上运行：`python3 -m http.server -d site`，再打开 http://localhost:8000。

代码在 AI（Claude Code）协助下编写。
