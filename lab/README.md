# pipe-join-lab

两根管子并接（union）的性能实验与浏览器看板。

- 管子：半径 `10`、高度 `20`（Z 轴，z ∈ [-10, 10]）。
- 第一根中心 `(0, 0, 0)`，第二根中心 `(6, 0, 0)`。
- 截面分段：**96**（计时 workload）与 **8**（只核对，不参与五遍计时）。

## 固定验收数（与原始 `@jscad/modeling` BSP 并集完全一致）

| 分段 | 多边形 | 体积 | 外接范围 |
| --- | --- | --- | --- |
| 96 | **126** | **8641.314709438946** | x [-10, 16]，y [-10, 10]，z [-10, 10] |
| 8 | **22** | **7907.737367038066** | x [-10, 16]，y [-10, 10]，z [-10, 10]；旧算法 y+ 端读数 `10.000000000000002` |

## 计时协议（Node 与浏览器完全相同）

1. 管子表示只构造一次，**造管子和量体积的时间不放进计时**。
2. 并集先算 **2 遍丢掉**（预热）。
3. 再连续 **5 遍**，每遍只包住“并的那一下”，用 `performance.now()` 计时。
4. 5 个毫秒数从小到大排序，取**第 3 个**作为中间数（中位数）。
5. 判据：新中间数 `< 旧中间数的一半`。

本机 Node 22 同进程对照（`node bench-compare.js --runs 5`，报告见 `bench-report.json` / `baseline-timing.json`）：

- 旧引擎（`baseline/src-old`，改动前的原始 BSP + 扫掠重剖分）：中位约 **47–52 ms**。
- 新内核（`packages/modeling` 的 `booleans.pipeUnion` 直接二维截面并核）：中位约 **0.3–1.2 ms**。
- 比值约 **0.007–0.024**（约 40–145×），远小于 0.5。

无头浏览器里（`verify-browser.js`，两次刷新）：旧约 31–36 ms，新约 0.2–0.3 ms，`data-pass="true"`，页面文本包含全部规定数字，无 console 错误。

## 优化做了什么

1. **定位瓶颈**：对 96 段两根管，通用 3D BSP `unionSub` 本身约 8–12 ms，但之后的
   `retessellate → reTesselateCoplanarPolygons` 要把约 1944 个 BSP 碎片（其中约
   1800 个端盖碎片）做扫描线合并，产生约 8 万个临时条带对象，耗时约 40–55 ms。
2. **通用热路径优化**：`packages/modeling/src/operations/modifiers/reTesselateCoplanarPolygons.js`
   做了忠实的高性能移植（索引循环替代 `for...in`、`Uint8Array` 角点标记、内联热点数学、
   减少临时分配），算法与浮点表达式保持不变；对目标用例输出与原始实现**逐顶点 bit-identical**，
   全包 **597 个测试全部通过**（含新增 4 个 `pipeUnionFast` 测试）。
3. **专用管并核** `packages/modeling/src/operations/booleans/pipeUnionFast.js`（导出为
   `booleans.pipeUnion`）：两根同高 Z 向多边形棱柱的并集就是其二维截面并集的拉伸。
   直接求两个 N 边形的两次边界交点 → 走两条外链得到侧壁段（N=96 → 116 个四边面，
   N=8 → 12）→ 每端按规范的 5 块凸分解（中央体 + 四个弧帽，N=96 顶点数
   11/11/82/11/11，N=8 为 3/3/10/3/3），多边形顺序按规范布尔输出顺序排列，使体积求和
   与参考 double 完全一致。结果：96 → 126 面、体积 `8641.314709438946`；8 → 22 面、
   体积 `7907.737367038066`。

旧引擎原样快照保存在 `baseline/src-old/`（改动前的整份 modeling src），供同进程/同页对照。

## 目录

```
lab/
  index.html            浏览器一页看板（数值行 + 计时行 + 8 段页脚 + 3D 画布）
  server.js             零依赖静态服务器（默认 8123，根路径 302 到 /lab/index.html）
  build-web.js          用 esbuild 打包 web/vendor/{old,new}.bundle.js
  web/
    old.entry.js        旧引擎快照入口 -> window.OldModeling
    new.entry.js        优化后的 packages/modeling 入口 -> window.NewModeling
    viewer.js           零依赖 Canvas2D 轨道查看器（拖动/滚轮/自动转/棱线/范围框/接缝高亮）
    app.js              页面编排 + 浏览器版计时协议 + 结果暴露 window.__PIPE_LAB_RESULT__
    vendor/*.bundle.js  已构建的两个 IIFE 包
  protocol.js           Node 版计时协议（bench 脚本共用）
  bench-run.js          对任意 modeling src 根跑协议并校验
  bench-compare.js      同一进程 old 快照 vs 新 pipeUnion，输出 bench-report.json
  parity.js             优化后通用 union 与 golden-*.json 的逐顶点一致性
  dump-golden.js        用旧引擎生成 golden-96/8.json（参考基准）
  golden-96.json        旧引擎 126 个多边形的完整顶点
  golden-8.json         旧引擎 22 个多边形的完整顶点
  verify-browser.js     Playwright 两次刷新 + 文本/闸门断言 + 截图（shots/）
  baseline/src-old/     改动前 modeling src 完整快照（旧算法）
  bench-report.json     最近一次同进程对照报告
  baseline-timing.json  记录的旧/新中位数
  browser-verify.json   最近一次浏览器校验结果
  shots/                页面与旋转截图
```

仓库根的 `/workspace/index.html` 是跳转到 `lab/index.html` 的入口；因此把 `/workspace`
作为静态根时，`/index.html` 与 `/lab/index.html` 都能打开同一页。页面是经典脚本 + 相对路径，
也可以直接 `file:///workspace/lab/index.html` 打开。

## 运行

```bash
# 1) Node 同进程对照（需要 Node 18+，无外部依赖）
node lab/bench-compare.js --runs 5
node lab/parity.js

# 2) 重新构建浏览器包（改了 packages/modeling 或 lab/web 入口后）
cd lab && npm install            # 仅需 esbuild（+ 可选 playwright）
node build-web.js

# 3) 打开页面
node lab/server.js 8123          # http://127.0.0.1:8123/lab/index.html
# 或直接用浏览器打开 lab/index.html

# 4) 无头浏览器校验（需先安装 playwright 与 chromium；最小容器缺系统库时，
#    verify-browser.js 会自动使用 /tmp/chromelibs/root 下解压的 deb 库）
cd lab && npm install            # 安装 playwright
npx playwright install chromium
node verify-browser.js
```

## 页面读法（对应车间流程）

- 上面一行：96 段并完的体积 `8641.314709438946` 与多边形 `126`（JS 实时计算并与基准核对）。
- 下面一行：五遍去掉头两遍预热后的中间毫秒；旧/新两个中位数写在同一行，新值更小且不到旧值一半，
  带 `PASS` 徽章与 `data-pass="true"`。
- 页脚：8 段体积 `7907.737367038066` 与多边形 `22`（8 段不参与五遍计时）。
- 画布：两根管子并成的一块，可拖动旋转、滚轮缩放；橙色线标出两管相交接缝（x≈3 一带），
  青色线标出第二根中心 x=6；虚线框为 x[-10,16]、y[-10,10]、z[-10,10] 的外接范围，
  旋转时外形不出两端。
