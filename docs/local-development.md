# Local development

当前本地验证基线使用 Node.js `24.21.0`、npm `11.19.0` 和 Medusa `2.23.0`。所有命令从仓库根目录执行。

## 当前生产验收状态（2026-12-22）

- 当前基线为 `b4fa35b`。该提交修复了空库 bootstrap 对 US Region 国家关联的误判，全新空库首次及重复初始化已通过本地和 Instabox 隔离复验。Instabox 使用只读挂载注入修复脚本，当前发布镜像尚未包含该修改。
- Instabox 已按 digest 拉取私有 `medusa-backend-private` 与 `medusa-storefront-private`。空库迁移及 API `/health`、Admin `/app`、Storefront `/store` 的 Caddy 主机回环 HTTP 检查通过。回环 HTTP 不代表公网 HTTPS 验收。
- Admin 图片上传至真实 R2、商品关联、Admin 回显和 Storefront SSR 图片 URL 已验证。`api.nivo.cc.cd` 与 `assets.nivo.cc.cd` 未解析，DNS 未切换，公网 HTTPS、正式媒体域名及浏览器加载未验收。
- 真实数据库备份已上传私有 `medusa-backup` 桶并在无网络独立 PostgreSQL 恢复成功，检查到 151 张用户表。恢复后的商品、订单及关联尚未逐项核对。定时任务、30 天生命周期和失败/超 24 小时告警尚未完成。
- 正式上线剩余工作和数据库回滚条件见 [`docs/production-deployment.md`](production-deployment.md)。下文日期较早的运行记录是历史记录，不能覆盖本段当前状态。

## Quality checks

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run compose:config
NEXT_PUBLIC_MEDUSA_BACKEND_URL=http://localhost:9000 \
NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY=pk_build_placeholder \
NEXT_PUBLIC_DEFAULT_REGION=us \
NEXT_PUBLIC_BASE_URL=http://localhost:8000 \
npm run build
```

### 本地验收快捷流程

无需手动拼接 Compose、bootstrap、key 注入和 WSL 转发命令，可从仓库根目录使用：

```bash
npm run local:acceptance -- status
npm run local:acceptance -- start
npm run local:acceptance -- e2e
npm run local:acceptance -- stop
```

脚本位于 `scripts/local-acceptance.sh`，也可直接执行 `./scripts/local-acceptance.sh <subcommand>`。子命令为：

- `status`：只读显示当前分支、Compose 状态、相关监听、bridge PID，以及 `Key configured: true/false`；绝不显示 key 值。
- `start`：从当前工作区重建并启动 PostgreSQL、Redis、Backend Server/Worker 和 Storefront，等待 `9000/health` 与 `8000` 就绪；每次都会运行幂等 `bootstrap:local`，应用当前本地 fixture（含 Manual Payment Region 关联）并写入/保留受保护的 `/tmp/local-publishable-key`（可用 `LOCAL_PUBLISHABLE_KEY_FILE` 改路径）。必须先有与 `LOCAL_ADMIN_EMAIL` 匹配的本地管理员。key 只在受保护容器文件与进程内存中传给 Storefront，不写入仓库或宿主机，也不打印。
- `forward`：只检查 Storefront 并启动/复用临时 WSL `eth0:8000 -> 127.0.0.1:8000` bridge；打印需要管理员权限手动执行的 Windows `portproxy add` 命令，不会替 Windows 修改持久规则。
- `e2e`：只运行现有 Playwright 测试，固定目标为 `http://localhost:8000`，不会启动服务；测试本身可能创建/修改/清理本地访客 cart。未配置 key 或 Storefront 未就绪时直接失败。可追加 Playwright 参数。
- `stop`：只杀掉本脚本记录且经过 marker 校验的 bridge PID，并执行 `docker compose stop`；不删除容器、卷、数据库记录或 cart。最后打印手动清理 Windows `portproxy delete` 的命令。

状态和临时诊断日志只放在被 Git 忽略、权限为 `0700` 的 `.claude/local-acceptance/`，不生成 trace、HAR 或 cookie 文件；`stop` 仅清理本脚本自己的临时日志。脚本不会自动执行 Windows portproxy 命令，不能把 `127.0.0.1`、WSL `eth0` 地址和 Windows 浏览器 origin 混用：浏览器验收统一使用 `http://localhost:8000`，并保持 `NEXT_PUBLIC_BASE_URL` 与精确 localhost origin 一致。

该快捷流程只解决本地启动与验收，不代表最终品牌 UI 已完成；当前 UI 仍是临时功能 baseline。Manual Payment 订单闭环已实现并纳入 e2e；Stripe 在线卡支付、production/staging 和 multisite/runtime theme switching 继续等待，不由脚本添加。

- 最新 CartFeedback 展示层抽取独立复核：专项主题 **91/91**、根测试 **228/228** 通过；根 lint/typecheck、隔离纯占位 Compose config 与不可达 Backend 下的完整根 build 均 exit 0，`git diff --check` 与未跟踪文件尾随空白检查通过。`CartFeedbackView` 现由 default theme 拥有纯 pending/result/uncertain 反馈展示，兼容入口 `CartFeedback` 保留，`useCartMutation`、`ResetCart`、`VariantPicker` 与 Web Locks/mutation 行为仍在主题之外；它是中性功能占位 UI，不是最终品牌设计。未做浏览器、hydration、视觉或 live Medusa 验证；详见下文对应记录。本次文档步骤未重跑门禁。
- 最新 ResetCart 展示层抽取独立复核：专项主题 **229/229**、根测试 **Backend 27/27、Storefront 229/229** 通过；根 lint/typecheck、隔离纯占位 Compose config 与占位公开变量下的完整根 build 均 exit 0，`git diff --check` 与未跟踪文件尾随空白检查通过。`ResetCartView` 现由 default theme 拥有警告文案、reset 按钮与反馈展示，输出与抽取前内联 markup 逐字节一致；`ResetCart`/`useCartMutation` 仍是拥有 reset mutation、Web Locks、pending/uncertain 门控与 router refresh 的客户端 controller。它是中性功能占位 UI，不是最终品牌设计。未做浏览器、hydration、视觉或 live Medusa 验证；详见下文对应记录。本次文档步骤未重跑门禁。
- 最新 Cart/Checkout 恢复展示层抽取独立复核：focused theme/cart/checkout **88/88** 通过（Storefront **216/216** 子集）；根测试 Backend **4 套件/27 项**、Storefront **216/216**，根 lint/typecheck、隔离占位 Compose config 与完整根 build 均通过，diff/untracked whitespace checks 通过。未做 browser、hydration、visual 或 live Medusa 验证；详见下文。本文档步骤未重跑门禁。
- 前序 Checkout 无活动/空购物车展示拆分独立复核：Backend **4 套件/27 项**、Storefront **214/214**，根共 **241 项**；主题边界 **77/77** 是 Storefront 子集，不重复累加。根 lint/typecheck、隔离占位 Compose 配置/完整根 build、diff 与未跟踪文件尾随空白检查通过；详见下节对应记录。本次文档步骤未重跑门禁。
- 前序 loading 展示拆分复核：Backend **27/27**、Storefront **207/207**（主题 **70/70** 为其子集），根 lint/typecheck、隔离占位 Compose/完整根 build 与空白检查通过；具体范围和限制见下节 loading 记录。
- 最新全局 404 占位基线独立复核：根 `npm test` 为 Backend **4 套件/27 项**、Storefront **220 项**（主题专项 **83 项**，为 Storefront 子集，不重复累加），0 失败/取消/跳过；根 lint/typecheck、隔离占位 Compose `config --quiet`、隔离占位完整根 build 均 exit 0，build 路由表含 `○ /_not-found`；`git diff --check` 与未跟踪文件尾随空白检查通过。`app/not-found.tsx` 只组合 `DefaultThemeLayout` + `GlobalNotFoundView`，是占位/基线实现，不是最终品牌/UI 设计；商品专属嵌套 404 仍为独立边界。未做浏览器、真实 HTTP 404 状态、hydration、视觉或 live Medusa 验证，详见下节对应记录。本次文档步骤未重跑门禁。
- 前序商品专属 404 拆分独立复核报告：根 lint/typecheck、隔离环境 Compose 配置校验与公开占位完整根 build 均通过；根 `npm test` 为 Backend **27/27**、Storefront **203/203**，0 失败/跳过；主题边界 **66/66** 已包含在 Storefront 203 项中，不能重复累加。`git diff --check` 及未跟踪文件尾随空白检查通过；Node `MODULE_TYPELESS_PACKAGE_JSON` 警告未通过修改 package.json 消除。静态测试与构建不证明真实 Next HTTP 404、初始错误壳、hydration 或浏览器视觉，详见下节。前序首页拆分独立复核报告：根 lint/typecheck、隔离占位 Compose 配置校验及完整根 build 均通过，首页保持静态生成；根 `npm test` 为 Backend **4 套件/27 项**、Storefront **200 项**通过，0 失败/取消/跳过；主题边界 **63 项**是 Storefront 的子集（新增首页 3 项、既有 60 项），不能重复累加，`git diff --check` 与 14 个未跟踪文件尾随空白检查通过。前序 Shipping/Returns policy View 报告的 Backend **27/27**、Storefront **197/197**、focused policy/theme **67/67**及门禁保持为下节历史记录。前序 CheckoutView **217 项（Backend 27、Storefront 190）**、专项 **55 项**及更早 Checkout 抽取 **204 项**保留为独立历史证据。本次文档步骤仅执行最终 diff 空白检查与 status，不重跑门禁。单独执行店面测试可用 `npm test --workspace=@b2c/storefront`；Backend 脚本测试可用 `npm run test:unit --workspace=@b2c/backend`。
- Storefront 测试覆盖原商品/区域/API 边界，以及购物车金额、数量、行归属、cookie/Origin、国家/Region/渠道一致性、失效与上游错误区分、地址/邮箱规范化与校验、shipping option 投影与归属校验、Items subtotal/Shipping/Estimated total 金额投影、支付 provider 白名单与诚实 Manual 文案、payment collection/session、complete union、订单确认页隐私投影、写入不重试、Web Locks 协调和 Medusa 2.23.0 离线 validator 合约。本轮新增覆盖 robots/sitemap、商品 JSON-LD/Open Graph 元数据、shipping/returns policy 状态及 shipping fixture 纯函数。这些业务离线测试不是浏览器交互或 E2E 测试；真实本地 Manual Payment 浏览器验收另见下文。
- 复核报告记录完整根 `npm run build` 在占位公开配置、不可达 Backend 下通过，包含 Backend、Admin 和 Storefront；未观察到 Backend 构建失败。运行报告另记录 fresh Storefront production build 通过。`/store`、`/store/[handle]`、`/cart`、`/checkout`、`/api/cart`、`/api/checkout`、`/robots.txt`、`/sitemap.xml` 动态执行，构建不依赖真实 Backend。编译检查确认服务端运行时读取保留；运行报告检查响应及客户端 JS 未见测试的 key/Backend 配置标记，不构成穷尽安全证明。
- 前序 Checkout 抽取 204 项报告的输出包含既有 Node module-type 警告、Backend 构建 fake Redis 与 Jest force-exit 提示；这是历史警告记录，不推断最新报告的警告情况。通过测试不等于没有运行时风险。

Backend 已包含 Resend Provider、订单确认/发货/密码重置模板和订阅器；本地 bootstrap 与 Manual Payment 订单闭环已验证。Admin multipart 商品图上传和真实 R2 流程已在 Instabox 隔离环境复验。生产 Compose/Caddy 已完成回环访问检查，真实备份已上传私有 R2 并在隔离 PostgreSQL 恢复。公网 DNS/HTTPS、正式媒体域名、30 分钟首次上线计时、恢复数据核对、定时备份告警和非空升级/回滚仍待完成。Stripe 在线卡支付仍暂缓。

## 本地 Resend 测试收件箱

`scripts/resend-test-inbox.mjs` 提供仅用于本地验收的 Resend 兼容 HTTP 收集器，不发送外部邮件。默认监听 `127.0.0.1:8787`，接受带 Bearer token 的 `POST /emails`，保存 `from`、`to`、`subject`、`html`、`text`、headers/tags 等字段，并提供 `GET /health`、`GET /messages`、`DELETE /messages`。

```bash
# 宿主机本地运行（例如配合本地 Worker 的 RESEND_API_URL）
RESEND_TEST_INBOX_PORT=18787 node scripts/resend-test-inbox.mjs

# Compose 网络内的 Worker 需要可达的容器名；验收时使用一次性容器：
docker run --rm --name resend-test-inbox \
  --network b2c-medusa-local_default \
  -p 127.0.0.1:18787:8787 \
  -e RESEND_TEST_INBOX_HOST=0.0.0.0 \
  -e RESEND_TEST_INBOX_ADMIN_TOKEN=local_inbox_token \
  -v "$PWD/scripts:/scripts:ro" \
  node:24-alpine node /scripts/resend-test-inbox.mjs

# 非 loopback 绑定必须提供管理 token；GET/DELETE /messages 使用：
# curl -H 'x-test-inbox-token: local_inbox_token' http://127.0.0.1:18787/messages

# 启动 backend-worker 时仅在进程环境注入：
# RESEND_API_KEY=local_test_key
# RESEND_FROM_EMAIL=store@example.test
# RESEND_API_URL=http://resend-test-inbox:8787/emails
```

该脚本保留真实 Resend Notification Provider、Worker、订阅器和模板渲染，只替换外部投递端；`RESEND_API_URL` 仅通过运行环境注入，不应写入真实密钥或提交到仓库。默认本地无 Resend 凭据时仍使用 `local-email`，不会真实投递。

## 本地 shipping fixture

`apps/backend/src/scripts/shipping-fixture.ts` 定义仅用于本地 bootstrap 的 fixture 值，`bootstrap-local.ts` 负责创建/复用并做写后校验：

- Fulfillment Set：`US Warehouse Shipping`（type `shipping`）；Service Zone：`United States`（country `us`）
- Shipping Profile：`Local Test Product Shipping`（type `default`），关联本地测试商品
- Shipping Option：`Standard Shipping`，type label `Standard` / code `standard` / description `5-7 day transit`，provider `manual_manual`，`price_type: flat`，USD `5.00`
- 这些值均为 **user-approved 本地业务值**：USD 5.00 flat、standard service、5-7 天 transit、**tax not inclusive**；不是生产费率或税务配置。

fixture 的纯函数（匹配条件、创建 payload、写后问题检查）有 Backend 单元测试覆盖；`isFixtureShippingOption` 以名称、service zone、shipping profile、provider 和 `price_type` 做稳定匹配，重跑不依赖硬编码 ID。

**本轮运行时结果（bootstrap、幂等和配送选择均已通过）：** 受控迁移成功后重建并启动当前 Backend/Worker，连续运行本地 bootstrap 两次均成功。已确认持久化且无重复的 `US Warehouse Shipping` fulfillment set、`us` service zone、`manual_manual` provider 关联、`Standard Shipping` option 和 `Local Test Product Shipping` profile；fixture 定义值为 USD 5.00 flat、Standard、5-7 day transit、tax not inclusive。Storefront 使用受保护 publishable key 启动，地址写入后真实 shipping-options 返回 1 个 Standard Shipping 选项；选择后 shipping method 持久化，店面请求并投影 `item_subtotal`，页面以 Items subtotal (before tax)、Shipping、Estimated total reported by store 显示 USD 10.00、USD 5.00、USD 15.00，刷新/复用 cookie 后保持；无效 option ID 被安全拒绝且已选配送方式与金额不变。

**商品媒体轮人工验收与清理已完成（2026-11-25，历史状态）。** 受保护记录为 `cleanup-complete`，该次重试无新的权限拒绝；当时独立只读确认预览/proxy 停止、四个服务容器退出、8000/9000/55432/56379 无监听，保留容器、网络和卷。媒体恢复、QA 商品/对象精确删除及业务不变的保存证据仍有效，见下文历史留存记录。后续购物车联调曾重新启动原服务和 production 预览；**购物车轮清理重试现已完成：两个空测试 cart 精确软删除（非物理清除），Windows 转发由用户手动移除并经只读注册表确认不存在，预览、forwarder 与服务均停止，数据库卷和原有业务数据保留**。无待重试的上述清理项，详见[购物车运行证据与验收状态](#购物车运行证据与验收状态)。本次独立复核只读检查进程/端口、Docker、Windows 注册表和保存证据并更新文档，未重启服务、重跑质量命令、查询实时数据库、访问 R2、执行购物车写入或重复删除。

以下命令为一般开发说明，不要求现在重启、重建或删除保留资源；当前没有运行中的预览入口，历史验收链接不代表服务可用。

### 官方 DTC shell 临时适配（2026-11-30，stage 3 已验证）

本阶段仅将 default theme 的 layout、tokens 与共享 CSS presentation 适配到官方 DTC starter 的临时视觉方向。平台/controller、真实 Medusa 数据读取、路由、既有链接、购物车/结账控制器及支付等待行为均保持不变；shell 合约仍是一个 skip link、header、`nav[aria-label="Main navigation"]`、`main#main-content.store-shell` 和 footer，并保留 `Payment not configured`。未新增国家路由、账号、搜索、collections、依赖或客户端平台逻辑。这是临时 UI baseline，不是最终品牌设计。

验证证据：`theme-boundary.test.mjs` **96/96**、根 `npm test` **233/233**；根 lint、typecheck、隔离 Compose config 与占位公开变量下完整根 build 均通过；`git diff --check` 和未跟踪文件尾随空白扫描通过。可访问 focus selectors 与响应式 shell selectors 仍存在。没有浏览器，因此 sticky-header stacking、focus-ring 对比度、footer 实际渲染与整体视觉仍未验证；Stripe/payment/order、最终 UI、browser/visual/live Medusa、production/staging 和 multisite 仍待后续。本次仅更新文档并执行最终 diff/status/whitespace checks，未启动服务、未读取真实环境、未改源码/env/CLAUDE、未暂存/提交/推送；既有历史记录保持不变。

### 首页官方 DTC hero 临时适配（2026-11-30，stage 4 已验证，分支 `ui/official-dtc-local-test`）

`apps/storefront/src/themes/default/home-view.tsx` 的 hero 现采用官方 DTC starter 的临时视觉方向：`section.hero[aria-labelledby="page-title"]` 居中的 eyebrow `Medusa storefront`、`h1#page-title` `Product browsing`、原 lede 文案，以及新增居中 `.hero-actions` 行（`/store` 的 `Browse products` 主 `.button` + `/cart` 的 `View cart` `.secondary-link`）。`app/globals.css` 仅做首页作用域调整：`.hero` 从旧的共享 `.hero, .card` 规则拆出为居中、无卡片表面的 hero（`.hero h1` 显示级字号、`text-wrap: balance`，`.hero .eyebrow`、`.hero .lede` 居中约束宽度），新增 `.hero-actions`/`.hero-actions .button`/`.secondary-link`，更宽 `.page-shell` gutter，移动端将 `.hero` 移出 bundle 卡片 padding 并将 CTA 全宽堆叠；`.hero`/`.hero-actions`/`.secondary-link` 无其他消费者，`.card` 无剩余用户。`HomeView` 保持静态、无 props、无 client directive/数据访问/platform 导入（仅 `next/link`），保留单一 `main.page-shell`、单一 h1、`aria-labelledby`、现有文案与两个链接；`app/page.tsx` 委托与平台/controller 边界未变。

这是临时 UI baseline，**不是最终品牌/UI 设计**。验证证据：专项 `theme-boundary.test.mjs` **96/96**、根 `npm test` **Backend 27/27、Storefront 233/233**、根 lint、typecheck、隔离 Compose config（占位值）与占位公开变量下完整根 build 均 exit 0；`git diff --check` 与 32 个未跟踪文件尾随空白扫描干净。未提供浏览器，hero 间距/字体视觉及无卡片观感仅由 selector/测试确认。Stripe/payment/order、最终 UI、browser/visual/live Medusa、production/staging 与 multisite/runtime switching 继续等待；本次仅更新四份当前文档并执行最终 diff/status/空白检查，未改源码/env/CLAUDE、未启动服务/测试/构建、未暂存/提交/推送，保留既有改动与历史记录。

### VariantPicker 展示层 placeholder 拆分验证（2026-11-30，独立复核报告）

`VariantPickerView`（`src/themes/default/variant-picker-view.tsx`）拥有商品选项/变体/购买状态 markup、加入购物车控件、反馈、View cart 链接、支付说明和 noscript 展示；这是中性功能 placeholder UI，不是最终品牌/UI 设计。`VariantPicker` controller 保留 selection state、初始化/匹配、可用性与购买规则、显式变体选择、精确 add mutation payload、pending/uncertain 门控、selection reset、回调 wiring 和 client island 边界；`ProductDetailView` 集成与 public props 未变。View 无 mutation、router、fetch、环境或平台服务导入。

专项 `theme-boundary.test.mjs` **95/95**、根测试 **232/232**（Backend 27）通过；lint、typecheck、placeholder-only production build、隔离 Compose 配置、`git diff --check` 与未跟踪文件空白扫描均通过。测试覆盖精确 payload、selection/purchase gating、markup、ARIA、form behavior 和 pending/uncertain disabling。未做浏览器、hydration、交互事件、视觉或 live Medusa 验证；本次只更新文档并执行最终 diff/status/空白检查，不重跑门禁、不启动服务、不改源码/env/CLAUDE、不暂存、提交或推送。

### Playwright 浏览器 smoke 验证（2026-11-30）

已完成并记录隔离 production Storefront 的 Playwright smoke：WSL bundled Chromium `159.0.8154.6` 可用，runtime data-URL smoke 通过 1 项；`apps/storefront/e2e/app-smoke.spec.ts` 纳入当前 e2e scope，Playwright app smoke **3/3 passed，0 failed**。首页 `/` 为 HTTP 200，`Product browsing` 可见，恰有一个 `main`/`h1`、一个 `/store` 链接和一个 `/cart` 链接，无 `pageerror` 或 console error。未知路径 `/__browser-smoke-missing__` 为 HTTP 404，`Page not found`、`Browse products`、`Back to home` 可见，恰有一个 `main`/header/footer，无商品文案或 `pageerror`；浏览器仅发出预期的 document-level 404 resource diagnostic。

测试期间用占位公开环境启动独立 Storefront production server 于 `127.0.0.1:8000`，之后停止 PID `810349` 并移除临时日志；Storefront typecheck/lint 与最终 git diff 检查通过。未启动真实 Backend/Compose，未使用真实 key/catalog，未验证图片、交互、hydration、视觉 diff、多 viewport、购物车、结账、支付、订单或 live Medusa。故此浏览器证据只覆盖隔离 production Storefront 的首页与全局 404 placeholder，不改变 placeholder/final UI waiting states。

### 真实本地商品/购物车浏览器 E2E（2026-11-30，运行报告）

新增 `apps/storefront/e2e/catalog-cart.spec.ts`，针对真实本地 Medusa 栈运行。既有 `playwright.config.ts` 未改：`testDir ./e2e`、`baseURL http://localhost:8000`、`trace/video: off`、单一 `chromium` 项目（Desktop Chrome）。浏览器为 Playwright bundled Chromium `159.0.8154.6`（`@playwright/test` `1.65.1`）。真实栈为 PostgreSQL/Redis healthy、`b2c-medusa-local-backend-server-1` healthy（`127.0.0.1:9000` `/health` 200）、`backend-worker-1` up、Storefront `127.0.0.1:8000`。后端源码未新于其镜像，未重建；bootstrap 未重跑（管理员、Store/Region/渠道/publishable key、已发布 `Test Product`/`TEST-001`/USD 10/库存 10/`US Warehouse` 均在）。Storefront 镜像按当前工作区重建（`docker compose -p b2c-medusa-local -f infra/local/compose.yaml up -d --build --no-deps storefront`），因为旧容器运行过期代码、缺少当前 404 壳层，导致既有 `app-smoke` 404 测试失败；重建后通过。真实 publishable key 从容器 `/tmp/local-publishable-key` 复制到受保护临时文件（mode 600，仅检查存在/长度，未打印值），用后删除。

**结果：** `npm run test:e2e --workspace=@b2c/storefront -- e2e/catalog-cart.spec.ts` → **1 passed, 0 failed**（2.6s）。该单 spec 运行针对当前源码：先停止 Compose storefront 容器释放 8000，再用 `next start -H 127.0.0.1 -p 8000 apps/storefront` 以运行时环境（`NEXT_PUBLIC_MEDUSA_BACKEND_URL=http://localhost:9000`、`NEXT_PUBLIC_DEFAULT_REGION=us`、`NEXT_PUBLIC_BASE_URL=http://localhost:8000`、受保护真实 key、`MEDUSA_BACKEND_URL_INTERNAL` 经 `env -u` 置空）启动；占位构建值确认未出现在 `.next/static`/`.next/server` 及服务页面的 `/_next/static` 引用中。全量 `npx playwright test --config apps/storefront/playwright.config.ts` → **4 passed, 0 failed**（含既有 `app-smoke.spec.ts` 2 项与 `browser-runtime.spec.ts` 1 项）。`npx tsc --noEmit` exit 0（spec 在 program 内），`npx eslint e2e/catalog-cart.spec.ts playwright.config.ts` exit 0。

**断言（真实数据）：** `/store` 200、`All products` h1、`Test Product` 卡片 `$10.00`；点击进入 `/store/test-product`，Size `One Size`、`SKU: TEST-001`、`$10.00`、`In stock`，`Add to cart` → `Item added to your cart.`；`/cart` 行数量 `1`、`Estimated line total: $10.00`、`Estimated totals (USD)` 为 `$10.00`；设为 `3` + Update → `Quantity updated.`，行与合计 `$30.00`；Remove → `Item removed.`、`Your cart is empty`、`Browse products`，无 cart-items 列表与合计。每次运行使用隔离 `browser.newContext()`，`finally` 清 cookie；spec 断言 `pageerror` 与非资源 `console.error` 为空（仅忽略 `Failed to load resource: ... status NNN`）。无 checkout、支付、订单、邮件或 R2 调用。

**只读 psql 核对：** `orders=0`、`payment_collection=0`、`payment_session=0`；本轮 2 个 cart（`cart_01M8NZ47CD3E6AP1SF48WTH9NV`、`cart_01M8NZ51WYRY5FVF91CCNQZ1RF`）与前序 5 个 cart 共 7 个，均 **0 active line items**（line items 已软删除），按清理策略未删除、需批准后处理。现有 4 行 `notification` 为 2026-11-24 的 `manual-resend-test` 历史记录。Backend 日志仅有 GET catalog/region 与 cart POST/GET/DELETE；worker 只处理 `cart.*`，0 订阅者；无通知、邮件、R2、支付或订单活动。

**服务与留存：** 仅停止本轮专属的宿主机 Next 进程（PIDs 839327/839329），临时文件（`/tmp/storefront-e2e-pk`、`/tmp/storefront-e2e-next.log`、`/tmp/storefront-build.log`、`/tmp/storefront-e2e-run.log` 及 scratch HTML/chunk 清单）已删除，端口 8000 释放；随后将之前运行的 Compose `storefront` 容器恢复为先前状态（up，`/` 200、`/store` 200）。5 个容器（postgres/redis healthy、backend-server healthy、backend-worker、storefront）保持运行；卷与原有业务数据保留；无 `down`/`rm`/prune 或卷删除；未改 `.env`。分支 `ui/official-dtc-local-test` 仍为 `39ace3f`，全部既有脏/未跟踪文件未触碰，`git diff --check` 干净，未 commit/push。新的 Playwright 产物仅 `apps/storefront/test-results/.last-run.json`（`passed`，无 trace/video/截图）。

**限制：** 仅本地、仅商品浏览→详情→购物车加购/改量/移除；不覆盖 checkout 完成、支付/Stripe、下单、邮件、R2 商品媒体或 Windows 转发访问。UI 仍是临时功能占位，不是最终品牌视觉，也不代表 production/staging 就绪。首次 `next start` 曾短暂绑定全部接口后重启到 `127.0.0.1`，该窗口未提供请求。含真实 key 的 Compose storefront 容器仍运行 dev 模式烘焙代码（与之前相同，未修改）。


当前 Storefront 只建立一个单站点静态 `default` theme boundary，准确范围为 `/` 静态首页 `HomeView`、`/store` 商品目录 View、`/store/[handle]` 成功详情与商品嵌套 not-found View、Cart 与 Checkout presentation View、既有 cart/checkout loading 边界展示、`/shipping` 与 `/returns` policy View 及 Storefront layout 壳层：`src/themes/default/catalog-view.tsx` 接收 allowlisted、可序列化的目录模型，`product-detail-view.tsx` 只接收公开 `Product` 和显式投影的区域 `countryCode`/`currencyCode`，`cart-view.tsx` 负责 Cart 展示，`global-not-found-view.tsx` 负责全局 404 占位文案与链接，`catalog-notice-view.tsx` 负责目录上游故障的中性安全提示展示（controller `components/catalog-notice.tsx` 仍拥有 unknown-error 处理、`CatalogError` 分类、`catalogErrorMessage` 映射与重试 URL 生成），`checkout-view.tsx` 负责 Checkout presentational UI，`layout.tsx` 提供 header/footer，`tokens.css` 提供 token 并由 `app/globals.css` 引入。详情路由仍负责动态渲染、数据获取、错误提示、404、metadata、canonical URL 和 JSON-LD；`app/cart/page.tsx` 仍负责服务端读取与恢复分支，`CartContents` / `useCartMutation` 继续作为客户端交互控制器并向主题 View 传入客户端回调。Checkout 的 `CheckoutForm` 继续作为 client-side interaction controller，拥有地址与配送状态、mutation、乐观配送选项选择及失败回滚；default theme `CheckoutView` 仅负责展示并通过 props 接收状态和事件回调。服务端 `app/checkout/page.tsx` controller 仍加载状态并处理恢复分支；仅无活动购物车与空购物车两处视觉分支委托 default theme `CheckoutNoActiveCartView` / `CheckoutEmptyCartView`。服务读取、分支优先级、issue/error 处理、metadata、dynamic 与 `StoreLayout` 继续由路由拥有，ready `CheckoutForm` 未变；unavailable 与 saved-cart recovery 展示片段仍内联。`ProductImage` 仍是兼容客户端岛；`VariantPicker` 客户端岛路径与实现、公开模型契约和依赖保持不变。

当前 Adapter / public View Model 位于 `src/lib/medusa-http.ts`、`src/lib/store-api.ts`、`src/lib/store.ts`、`src/lib/catalog.ts` 以及 cart/checkout/policy 模块。平台层继续负责 transport、运行时配置、分页和数据获取、错误处理、安全校验、cookie/origin、Web Locks、mutation、SEO 与金额行为；主题只负责布局、文案、组件展示、可访问视觉结构和品牌 tokens。`themes/default/public-model-contract.ts` 是 type-only contract，不复制 Medusa DTO，也不包含 transport、密钥、购物车身份或 mutation 安全逻辑。

当前准确范围为静态首页 HomeView + shell + catalog + product detail + 商品嵌套 ProductNotFoundView + 全局 404 占位基线 GlobalNotFoundView + Cart + Checkout + Shipping/Returns presentation View + tokens + 严格 type-only public contract；contract 的无用 runtime marker 已移除。Cart 的服务端恢复与客户端交互控制没有迁入主题；Checkout 的状态加载/恢复仍由服务端 `/checkout` controller 负责，交互 mutation 仍由 `CheckoutForm` controller 负责。`/shipping`、`/returns` 路由继续拥有数据获取、policy resolution、动态渲染、metadata 和既有 `StoreLayout`；`ShippingView`、`ReturnsView` 与共享 `PolicyShell` 只接收最小展示 props，区域只投影所需公开字段，`PolicyNotice` 保留兼容入口。平台层继续负责 transport、运行时配置、安全校验、cookie/origin、Web Locks、mutation、SEO、政策判定与金额行为；主题只负责展示，原规则和文案不变。首页由根路由同步委托无 props 的 `src/themes/default/home-view.tsx`，保留独立 `main.page-shell`，不使用 `DefaultThemeLayout` 或 `StoreLayout`；根布局、metadata 与既有 CSS 未改动。商品嵌套 404 仅展示已迁入主题，404 判定仍属平台；全局未匹配 URL 另有 `app/not-found.tsx` 占位基线（`DefaultThemeLayout` + `GlobalNotFoundView`），是占位/基线功能实现而非最终品牌设计，商品专属嵌套 not-found 仍为独立边界；恢复分支未完成主题化。真实 multisite、runtime theme switching、第二站点和独立站点部署仍待实现，不能把当前边界描述为全站 UI-only 替换。

### V1 首片最终验证记录（2026-11-28）

以下为最终验证报告的记录；本次仅整理文档，未重跑 tests/lint/typecheck/build 或启动服务。上文质量检查及下文真实 Medusa 联调的历史次数、方法和结果保持独立，不改写为本轮结果。

- **离线与构建：** `npm test --workspace=@b2c/storefront`、`npm run lint --workspace=@b2c/storefront`、`npm run typecheck --workspace=@b2c/storefront`、`npm run build --workspace=@b2c/storefront` 均通过；根 `npm test` 为 **27 Backend + 149 Storefront = 176**。`tests/theme-boundary.test.mjs` 有 14 个通过，覆盖实际 `CatalogView`/layout/`ProductImage` 的 React 静态渲染、价格、链接、ARIA、分页、空目录/超页、nullable 数据、壳层唯一性和 import 边界。
- **production Next HTTP/SSR：** 后端仅为本地 GET-only 内存 stub，不是真实 Medusa。有商品、末页、超页、空目录、安全上游错误，以及无 cookie 的 `/cart`、`/checkout` 均返回 200，含预期可见内容且只有一个壳层。后两者只覆盖无会话安全展示，不证明购物车或结账交互。
- **CSS：** 响应实际引用的编译 CSS 返回 200，六个 token 定义齐全，无未解析的本地 token import；这不是浏览器 computed-style 或视觉验证。
- **代码与证据边界：** Adapter/API/controller、金额格式化、mutation、安全与 SEO 代码未改变。React 静态渲染不覆盖事件或 hydration；Next HTTP fixture 不是浏览器、真实 provider 或新的真实 Medusa E2E，不替代既有真实 Medusa/用户手动验收历史。
- **结束与留存：** 报告确认两个临时进程均已停止、端口关闭、临时文件已移除，无新运行资源遗留。未使用数据库、Docker、真实 key/provider/用户 `.env`、业务写入或浏览器；未改动既有容器/卷或受保护历史证据。本次文档整理不启动任何服务。
- **工作区：** 报告中的 `git diff --check` 与未跟踪主题文件空白检查通过；`main` HEAD 为 `39ace3f`，theme/测试/文档仍未提交，未 commit/push。

### 商品详情拆分验证记录（2026-11-28）

以下记录实现及独立复核结果，不是本次文档更新重跑；上节首片测试数与 fixture 证据仍为历史记录。

- **离线与构建：** 该轮专项主题测试 **33 项**、Storefront **168 项**、Backend **4 套件/27 项**通过，根合计 **195 项**，既有主题断言保留。lint、typecheck、Compose 配置校验和占位公开配置下完整 Backend/Admin/Storefront production build 均通过；详情路由为动态服务端渲染，构建提示未启用缓存。
- **Controller/View 边界：** 实际 React 静态渲染及隔离路由测试覆盖公开输入和展示，成功空结果才 404，上游故障显示安全提示而非 404。主题无后端、环境变量或 SDK 运行时依赖；原 `ProductImage`/`VariantPicker` 岛未改动，路由继续拥有错误与 SEO 行为。
- **production Next HTTP/SSR：** 仅连接本地 GET-only 回环 fixture、使用占位 key；带图库、无图占位、转义内容详情与列表均 **200**，缺失商品 **404/noindex**，fixture 上游 **503** 显示安全提示 **200/noindex**。验证初始规格、图库顺序/加载优先级、价格库存、canonical/Open Graph、安全转义且可解析的 JSON-LD，以及壳层不重复。共 **12 次 fixture GET**，无非 GET 请求。
- **证据与资源边界：** 不是新真实 Medusa/browser/E2E 验证，未运行浏览器，不覆盖 hydration、图片实际加载或交互事件；未使用数据库、真实凭据、支付、邮件或 R2。报告确认临时工作区与进程清理完成，所用端口释放，`git diff --check` 通过。
- **本次文档步骤：** 只更新四份文档并执行 diff 空白检查，不启动服务或重跑上述质量/HTTP 验证；基线仍为 `main` / `39ace3f`，整个 theme 增量未暂存、提交、推送或新发布。没有 Next.js 升级、package 抽取、第二站点或主题运行时切换。

### Cart 展示层抽取审查记录（2026-11-28）

以下依据 Cart 抽取审查报告记录，不是本次文档步骤重新运行的结果；首片主题、商品详情及下文真实 Medusa/用户手动验收证据保持独立。

- **审查结论与范围：** 审查完成，未发现需要修改 Cart 视图实现的缺陷。Cart 视觉 View 已属于静态 default theme；`app/cart/page.tsx` 保留服务端读取与恢复分支，`CartContents` 继续使用既有 `useCartMutation`，向主题 View 传入客户端回调。cookie/Origin、Web Locks 与 mutation 仍归平台/客户端交互层，`ProductImage` 仍是兼容客户端岛。
- **回归覆盖：** 变更连线、禁用状态与反馈、重置、金额语义、空购物车、路由恢复和主题导入边界；不把回归覆盖描述为新增浏览器/hydration、视觉或真实 Medusa E2E 验证。
- **最新门禁：** 根 lint、typecheck、Compose 配置、占位环境完整构建和 `git diff --check` 均通过；测试 **203 项（Backend 27，Storefront 176）**。测试输出有 Node 实验性 VM Modules 和 `MODULE_TYPELESS_PACKAGE_JSON` 警告；构建、lint、typecheck 无警告。未报告最新专项主题测试数，不从总数推算。
- **相关文件：** `src/themes/default/cart-view.tsx`、`src/components/cart-contents.tsx`、`src/components/cart-feedback.tsx`、`tests/theme-boundary.test.mjs`、`tests/totals-display.test.mjs`（均相对 `apps/storefront/`）。
- **操作边界：** Cart 审查保留其他既有工作区修改；未启动服务、修改运行环境、暂存、提交或推送。本次只编辑四份文档并执行 `git diff --check`，不重跑测试、构建、Compose 校验或服务。当时不宣称 Checkout/policy 已抽取或多站点主题交换已证明；后续 Checkout 展示层抽取验证见下节，支付/Stripe/订单与 staging/production 缺口不变。

### Checkout 展示层抽取历史验证记录（2026-11-28，前序 204 项报告）

以下依据 Checkout presentation extraction 验证报告记录；本轮文档更新不重跑相关门禁或启动服务。

- **职责拆分：** `CheckoutForm` 仍是 client interaction controller，持有地址/配送状态与 mutations，继续进行乐观配送选项选择并在 mutation 失败时回滚。`src/themes/default/checkout-view.tsx` 的 `CheckoutView` 是纯展示层，接收状态和回调。服务端 `/checkout` controller 仍加载 checkout state 并处理 recovery 分支。
- **测试：** `tests/totals-display.test.mjs` 移除重复 mock，改为渲染实际抽出的 `CheckoutView`；`tests/theme-boundary.test.mjs` 增加实际 Checkout controller/View 边界和交互覆盖。根测试 **204 项（Backend 27、Storefront 177）**通过。
- **质量门禁：** lint、typecheck、Compose 配置、占位 production build、`git diff --check` 均通过。警告限于既有 Node module-type、Backend 构建 fake Redis 与 Jest force-exit 提示。
- **边界：** 这是离线/组件级覆盖，不是浏览器或 hydration 验证，不是新的真实 Medusa E2E。未使用真实浏览器；不声称 checkout 浏览器 E2E。payment collection/session、Stripe、order submission、cart complete 和最终购买仍未实现。
- **主题状态：** 该轮主题边界覆盖 shell/catalog/product detail/cart/checkout；当时 policy View 与真实 multisite 仍待抽取/验证。文档更新未改源码或环境，未启动服务，未 commit/push。

### CheckoutView 直接回归历史记录（2026-11-28，前序 217 项报告）

- **变更与覆盖：** 仅在 `tests/theme-boundary.test.mjs` 增加 **13 项**直接 CheckoutView 回归，复用现有 React/VM harness、实际 checkout projections 与 `ProductImage`；既有 catalog/product/cart 断言保留。覆盖地址字段和回调、配送选项与不可用状态、合计与缺失价格、可访问的 disabled/pending 反馈、不可用支付控件及投影隐私。
- **通过门禁：** 专项 **55 项**，根 **217 项（Backend 27、Storefront 190）**；根 lint/typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 下 Compose 配置校验、隔离环境与占位公开变量下完整根 build 均通过。上节 **204 项**仍为前序历史结果。
- **职责不变：** `CheckoutForm` 保留客户端状态/mutation、pending/uncertain、乐观配送选择和失败回滚；`CheckoutView` 只负责展示并转交回调。服务端 page 的加载/recovery、`ProductImage`/客户端岛、字段 allowlist、metadata 与 API 契约均未改变。
- **证据边界：** 实际 View 静态渲染和直接 handler/callback 测试，不是浏览器、DOM、hydration、图片实际加载或新增 live Medusa E2E。当时 policy View 抽取、真实 multisite、runtime theme switching 和独立发布仍是未来工作；Stripe/payment/order 仍暂缓/未实现。
- **操作边界：** 测试轮未改源码/env、启动服务、暂存、提交或推送；本次仅更新四份文档并执行 `git diff --check`，不重跑门禁，不改 CLAUDE/源码/env/Git 历史/服务，保留其他既有工作区改动。

### Shipping/Returns policy View 抽取验证（2026-11-28，独立复核报告）

- **职责拆分：** `src/themes/default/shipping-view.tsx`、`returns-view.tsx` 和共享 `policy-shell.tsx` 仅负责展示；`index.ts` 提供静态入口，`components/policy-notice.tsx` 保留兼容入口。`app/shipping/page.tsx`、`app/returns/page.tsx` 保留数据获取、policy resolution、最小区域投影、动态渲染、metadata 和既有单一 `StoreLayout`。政策运行时/业务规则与文案均未改变，不把完整 Region/metadata 或服务配置传给主题。
- **复核范围：** 安全失败/未发布状态、USD fallback/无效 metadata 语义、格式化、税与零价格区分、可选退货条款、安全转义、单一壳层和严格主题 import 边界。`theme-boundary.test.mjs` 与 `storefront-ports.test.mjs` 覆盖此增量；独立复核未发现 scoped policy 缺陷，无需修改源码。
- **通过门禁：** 根 `npm test`：Backend **27/27**、Storefront **197/197**；focused policy/theme **67/67**、0 failures。根 lint（另含 scoped policy ESLint）、根 typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 与隔离占位环境下 Compose 配置校验、隔离占位环境完整根 build、`git diff --check` 及未跟踪文件尾随空白检查均通过。前序 Checkout **217 项**仍为历史结果。
- **证据/操作边界：** 本轮无浏览器、hydration、视觉、live HTTP/Medusa、服务/provider/凭据或外部 API 验证。仅证明 shell/catalog/detail/cart/checkout/shipping/returns 展示边界，不代表首页/404、恢复分支、全站主题化、runtime theme switching 或 multisite 完成。Stripe/payment/order、生产与独立站点部署仍暂缓/未实现。本次只编辑四份文档并执行最终 diff 空白检查/status，不重跑测试/构建、启动服务、改源码/env/CLAUDE、暂存、提交或推送；保留其他既有改动。

### 首页展示层拆分验证（2026-11-28，独立复核报告）

- **实现与不变量：** 原首页 JSX 原样迁移至 `src/themes/default/home-view.tsx`，除函数名外源码一致；`themes/default/index.ts` 导出 `HomeView`，`app/page.tsx` 同步、无参数地返回 `<HomeView />`。View 无 props，唯一显式运行时依赖为 `next/link`；文案、`/store`/`/cart` 链接、ID/classes、`aria-labelledby` 与单一 main/h1 保持不变。首页保留独立 `main.page-shell`，不引入 `DefaultThemeLayout`、`StoreLayout` 或嵌套 main；根布局、metadata、既有 CSS 及其他路由/controller/platform 边界不变。
- **覆盖与门禁：** 实际 React 静态渲染的精确 HTML、空 props 路由委托、同步无参数声明、源码导入与编译后运行时依赖断言均通过，独立复核无需修复。根 `npm test`：Backend **4 套件/27 项**、Storefront **200 项**通过，0 失败/取消/跳过；其中主题边界 **63 项**（新增首页 3 项、保留既有 60 项）是 Storefront 子集，不重复累加。根 lint/typecheck 均通过；`env -i`、独立 HOME、`COMPOSE_DISABLE_ENV_FILE=1` 与纯占位配置下 Compose `config --quiet` 通过，未启动服务；`env -i`、隔离 PATH/HOME 与指定公开占位变量下完整 Backend/Admin/Storefront 根 build 通过，首页保持静态生成。`git diff --check` 与 14 个未跟踪文件尾随空白检查通过；门禁前后 58 个 Storefront 源码及主题测试文件 SHA-256 一致。日志为 `/tmp/medusa-home-final-tests.log` 与 `/tmp/medusa-home-final-build.log`。
- **非阻断提示：** 测试出现 Node `MODULE_TYPELESS_PACKAGE_JSON`、实验性 VM Modules 与 Jest forceExit 提示。`build-check` 技能加载器因执行权限不足未加载；验证方直接逐项完成门禁，未改权限或配置。
- **证据与操作边界：** 以上依据实现及独立复核报告，不是本次文档步骤重跑；没有浏览器、hydration、视觉响应式或真实 Medusa 联调，未启动服务、读取环境文件/凭据或访问真实 provider/业务接口。404/恢复分支、全站 UI-only 替换、runtime theme switching、multisite、独立部署及生产能力未由此完成；Stripe/payment/order 仍暂缓或未实现。本次仅更新四份文档并执行 `git diff --check`/status，未改源码/env/CLAUDE、暂存、提交或推送，其他既有工作区改动保留。

### 商品专属 404 展示层拆分验证（2026-11-28，独立复核报告）

- **展示与平台边界：** 同步、无 props 的 `src/themes/default/product-not-found-view.tsx` 经默认主题入口导出 `ProductNotFoundView`，`app/store/[handle]/not-found.tsx` 仅同步委托该 View。保留原 `section.notice`、文案、class 和 `/store` 链接；View 不含 shell/main，实际 `/store` layout 仍提供唯一外壳。平台仍只在已发布商品查询成功且为空后，在上游 catch 外调用一次 `notFound()`；上游故障继续显示安全 `CatalogNotice`，metadata 不变。本次抽取未修改商品 `page.tsx`，该文件既有工作区改动与此增量无关。未新增全局 `app/not-found.tsx`，未匹配 URL 仍保留 Next fallback。
- **覆盖与门禁：** 新增 3 项测试，覆盖实际导出身份、精确静态 HTML/链接、同步无 props 委托与继承真实 `StoreLayout` 后单一壳层；既有成功空查询、上游错误和 metadata 测试保持通过。专项主题 **66/66**、根 Backend **27/27** 和 Storefront **203/203**，0 失败/跳过；66 项已包含在 Storefront 203 项中，不另加。根 lint/typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 与 `env -i` 隔离环境下 Compose 配置校验、`env -i` 和公开占位配置下完整根 build、`git diff --check` 与未跟踪文件尾随空白检查通过。Node `MODULE_TYPELESS_PACKAGE_JSON` 警告未通过修改 package.json 消除。
- **证据与操作限制：** 静态渲染/路由测试与构建不证明真实 Next HTTP 404 状态、初始 HTML 404 呈现、hydration 或浏览器视觉；下文前序真实 HTTP 记录中的自定义文案/链接只确认存在于 hydration payload、初始 HTML 为 Next 错误壳的观察保持不变，本次抽取未复验该行为。恢复分支、全站 UI-only 替换、真实 multisite、运行时主题切换、独立部署和生产能力未完成；Stripe/payment/order 仍暂缓或未实现。以上记录实现及独立复核报告，本次仅更新四份文档、执行 diff/status 与未跟踪文件尾随空白检查，不重跑门禁/服务，不改源码/env/CLAUDE，不暂存、提交或推送，保留其他既有改动。

### 全局 404 占位基线验证（2026-11-28，独立复核报告）

- **展示与边界：** 新增 `apps/storefront/src/app/not-found.tsx`，只组合 `DefaultThemeLayout` + `GlobalNotFoundView`；`src/themes/default/global-not-found-view.tsx` 经默认主题入口导出。View 是静态 `section.notice`，含 "Page not found" 标题、说明文案和两个链接（`/store` 为 `.button`，`/` 为 "Back to home"），不访问平台层、运行环境、metadata、`notFound()` 或 `next/navigation`。全局 404 是**占位/基线**功能实现，不是最终品牌或 UI 设计；商品专属嵌套 not-found（`app/store/[handle]/not-found.tsx` → `ProductNotFoundView`，继承 `/store` layout 唯一外壳）仍是独立的一条边界。路由/平台边界继续拥有 404 处理，主题只拥有中性文案与链接。
- **实际门禁：** 根 `npm test`：Backend **4 套件/27 项**、Storefront **220 项**，0 失败/取消/跳过；其中主题专项 `apps/storefront/tests/theme-boundary.test.mjs` **83 项**，已包含在 Storefront 220 项内，不重复累加。根 `npm run lint` 与 `npm run typecheck` 均 exit 0（Backend "No lint issues found."，Storefront ESLint 无 warning）。`COMPOSE_DISABLE_ENV_FILE=1` 与 `env -i`（显式 PATH/HOME、纯占位 `POSTGRES_PASSWORD`/`JWT_SECRET`/`COOKIE_SECRET`）下 `docker compose -f infra/local/compose.yaml config --quiet` exit 0，未 `docker up`。`env -i` 显式 PATH/HOME 与公开占位变量下完整根 `npm run build` exit 0，Storefront Next.js 15.5.29 编译并生成 4/4 静态页，路由表包含 `○ /_not-found`（作为预渲染路由存在）。`git diff --check` exit 0；全部未跟踪文件尾随空白扫描无匹配。非阻断提示：Node `MODULE_TYPELESS_PACKAGE_JSON`（`src/lib/catalog.ts`）、Backend Jest 实验性 VM Modules 与 forceExit 提示、隔离 `env -i` 构建下未配 Redis 的 fake Redis 提示。
- **证据与操作限制：** 本轮未做浏览器、真实 HTTP 404 状态、hydration、视觉或 live Medusa 验证。上文前序真实 HTTP 记录中“自定义文案/链接只确认存在于 hydration payload、初始 HTML 是 Next 错误壳”的历史观察保持不变，本次未重新验证，也未消除该限制。商品专属 404 阶段“未新增全局 `app/not-found.tsx`”保留为该阶段历史事实；该阶段 **203/203** 等前序计数保留为历史结果。本次仅更新四份文档并执行 diff/status 与未跟踪文件空白检查，不重跑门禁、不启动服务、不改源码/env/CLAUDE、不暂存、提交或推送，保留其他既有改动。

### Cart/Checkout loading 展示层拆分验证（2026-11-28，本次复核）

- **范围：** 两个既有 Next `app/cart/loading.tsx`、`app/checkout/loading.tsx` 保留为同步、无参数委托，default theme 入口导出 `CartLoadingView` / `CheckoutLoadingView`。原 JSX、文案、Unicode 省略号、独立 `main.store-shell[aria-busy="true"]`、单一 h1 和 `p[role=status]` 完全保留；View 无 props、无显式运行时导入。不加共享布局、客户端依赖、额外边界、全局 loading 或 skeleton，mutation pending 反馈不变。
- **实际门禁：** 专项主题 **70/70**（新增 4 项，已含在 Storefront 内），根 Backend **4 套件/27 项**、Storefront **207/207**，共 **234 项**，0 失败/取消/跳过。根 lint/typecheck、`env -i`/独立 HOME/`COMPOSE_DISABLE_ENV_FILE=1`/纯占位 Compose 配置校验、隔离 PATH/HOME 与公开占位完整 Backend/Admin/Storefront build 均 exit 0；Backend URL 为不可达 `http://127.0.0.1:9`，key 为 `pk_build_placeholder`，region 为 `us`，base URL 为 `http://localhost:8000`。diff 与 17 个未跟踪源码/测试文件尾随空白检查通过。Node module-type/实验 VM Modules、Jest forceExit、构建 fake Redis、遥测说明与 npm 更新通知为非阻断提示；`build-check` 加载器权限不足，直接逐项完成门禁，未改权限/配置。
- **证据限制：** 精确 React 静态渲染、导出/空 props 委托和源码/编译依赖检查不证明浏览器、Suspense streaming、hydration、视觉或真实 Medusa 行为；是否出现 loading 取决于 suspension/navigation，不保证每次请求可见。未读取真实 env/凭据、启动服务、调用 live API/provider、改 CSS/controller/依赖/env/CLAUDE、暂存、提交或推送。复核无需修复源码，保留其他既有改动并更新四份文档；前序次数与结论保留为历史，恢复分支、全站 UI-only、multisite、运行时主题切换和支付/订单限制不变。

### Cart/Checkout 恢复展示层抽取验证（2026-11-28，独立复核报告）

- **职责边界：** Cart/Checkout 的服务不可用与 saved-cart issue markup 现委托 default theme views；安全错误映射及 issue 判定仍由路由/controller 拥有。Cart 的 ResetCart 客户端 mutation 由 controller 作为 ReactNode slot 提供给主题 View，其警告文案/按钮/反馈展示现委托 default theme `ResetCartView`，mutation、Web Locks、pending/uncertain 门控与 router refresh 仍归 controller。retry/link 语义、分支优先级与顺序、服务读取、metadata、dynamic 和单一 'StoreLayout' 均未改变；Checkout 的 no-cart/empty-cart 与 normal presentation 已在前序抽取，Cart normal ready View 保持不变。
- **验证证据：** 专项 'theme-boundary.test.mjs'、'cart-boundary.test.mjs' 与 'checkout-boundary.test.mjs' 共 **88/88** 通过；这是 Storefront **216/216** 的子集，不另加。根测试 Backend **4 套件/27 项**、Storefront **216/216** 通过。根 lint、typecheck、隔离占位 Compose config、占位公开变量完整根 build、'git diff --check' 与未跟踪文件 whitespace 检查均通过。既有 'MODULE_TYPELESS_PACKAGE_JSON'、Backend experimental VM modules 警告保留；build 使用 fake Redis（未提供 redisUrl）。
- **限制：** 未做浏览器、hydration、视觉或 live Medusa 验证。

### Checkout 无活动/空购物车展示拆分验证（2026-11-28，独立复核报告）

- **范围与不变量：** 仅把 `/checkout` 无活动购物车、空购物车两处 JSX 提取为 `src/themes/default/checkout-no-active-cart-view.tsx` / `checkout-empty-cart-view.tsx`，主题入口导出 `CheckoutNoActiveCartView` / `CheckoutEmptyCartView`。两者同步、无参数、只依赖 `next/link`，原文案、标签、classes、`/store` 与 `/cart` 链接不变。路由继续负责服务获取/读取及异常捕获 → saved-cart issue → null cart → empty lines → ready `CheckoutForm` 的优先级、issue/error 恢复、metadata、dynamic 和单一 `StoreLayout`；ready 表单未变，unavailable 与 saved-cart recovery 展示片段仍内联。
- **复核与门禁：** `node --experimental-strip-types --test apps/storefront/tests/theme-boundary.test.mjs` **77/77**，新增 7 项；根 `npm test` Backend **4 套件/27 项**、Storefront **214/214**，共 **241 项**，0 失败/跳过。77 项已含于 Storefront，不另加。实际路由/View 测试覆盖精确 HTML、单一壳层、全部 issue 对 null/空/有商品 cart 的优先级、服务获取与读取两种异常以及 ready 表单；独立复核未发现缺陷，无需源码修复。根 lint/typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 与 `env -i` 纯占位 Compose `config --quiet`、`env -i` 显式 PATH/HOME 与公开占位完整 Backend/Storefront 根 build 均 exit 0；`git diff --check` 和全部未跟踪文件尾随空白检查通过。既有 Node `MODULE_TYPELESS_PACKAGE_JSON` 警告、正常构建遥测和未配置 Redis 时 fake Redis 提示保留，未改依赖/配置。
- **证据与操作限制：** 以上记录前序实现/独立复核，不是本次文档步骤重跑；无浏览器、hydration、视觉或 live HTTP/Medusa 验证，未启动服务或调用外部 API。全站 UI-only、multisite、运行时主题切换及支付/订单限制不变。此次只更新四份文档并执行 diff/status/空白检查，不改源码/env/CLAUDE，不重跑测试/build/Compose，不暂存、提交或推送；保留其他既有工作与历史阶段计数。`document-release` 加载器执行权限不足，未改权限/配置，直接完成限定文档步骤。

### CatalogNotice 展示层抽取验证（2026-11-29，独立复核报告）

- **展示职责：** `src/themes/default/catalog-notice-view.tsx` 的 `CatalogNoticeView` 同步、prop 驱动、零 import，只接收 `title`/`message`/`retryHref` 三个纯字符串；输出与抽取前的内联 markup **逐字节一致**（`section.notice[role=status][aria-labelledby=notice-title]`、`h1#notice-title`、`p`、原生 `<a class="button">Try again</a>` 与整请求重试注释保留）。它是**中性功能占位展示**，不是最终 UI/品牌设计。
- **平台不变量：** `src/components/catalog-notice.tsx` 仍是薄 controller，保留 `error: unknown` 处理、`CatalogError` 分类与安全的 `catalogErrorMessage` 映射，只向主题传三个字符串 props，原始错误不跨主题边界。`/store` 保持分页感知重试（`/store?page=N`，越界页经未改动的 `parsePage` 收敛）；`/store/[handle]` 仍经 `productHref(handle)` 编码重试；成功空商品仍在上游 catch 之外调用 `notFound()`；metadata/JSON-LD/canonical 与动态渲染不变。
- **复核与门禁：** 根 `npm test` 为 Backend **4 套件/27 项**、Storefront **225/225**，0 失败/取消/跳过；`tests/theme-boundary.test.mjs` **88/88**（为 Storefront 子集，不重复累加）。根 lint/typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 与 `env -i` 纯占位 Compose `config --quiet`、`env -i` 显式 PATH/HOME 与公开占位完整根 build 均 exit 0；`git diff --check` 与全部未跟踪文件尾随空白检查通过。保留既有 Node `MODULE_TYPELESS_PACKAGE_JSON` 警告、Backend 实验性 VM Modules 与构建 fake Redis 等非阻断提示。
- **限制：** 这是静态渲染、源码等价与边界测试证据，不是浏览器、hydration、视觉或 live Medusa 验证；未启动服务或调用外部 API。全站 UI-only、多站点、运行时主题切换、支付/订单与生产限制不变。

### CartFeedback 展示层抽取验证（2026-11-30，独立复核报告）

`CartFeedbackView`（`src/themes/default/cart-feedback-view.tsx`）现由 default theme 拥有纯 pending/result/uncertain 反馈展示，markup 与抽取前逐字节一致；pending 优先于陈旧 result，pending 时隐藏 uncertain 重载链接，消息作为 React 文本渲染。View 仅 type-only 导入 `MutationResult`，不依赖 mutation hook、router、fetch、`@/lib/` 或平台层。`components/cart-feedback.tsx` 是薄客户端兼容再导出，`useCartMutation` hook body 未变；Cart `ResetCart`、`VariantPicker`、`CartContents`、Web Locks 与 mutation 行为仍在主题之外，兼容的 `CartFeedback` 命名导出身份保持。该 View 是**中性功能占位 UI，不是最终品牌/UI 设计**。

专项 `theme-boundary.test.mjs` **91/91**、根 `npm test` **228/228** 通过；根 lint/typecheck、隔离纯占位 Compose config、不可达 Backend `http://127.0.0.1:9` 下完整 production build 均 exit 0，`/cart` 与 `/checkout` 保持动态；`git diff --check` 及全部 30 个未跟踪文件尾随空白检查通过。未做浏览器、hydration、视觉、live Medusa、multisite、支付或订单验证；本轮未启动服务、读取真实 env/凭据或调用外部 API。本次只更新文档并执行最终 diff/status/空白检查，不重跑上述门禁、不改源码/env/CLAUDE、不暂存、提交或推送，保留历史计数与其他工作区改动。

### ResetCart 展示层抽取验证（2026-11-30，独立复核报告）

`ResetCartView`（`src/themes/default/reset-cart-view.tsx`）现由 default theme 拥有 reset 控制的纯展示：警告文案（含 "browser’s" 弯引号）、`<button className="button" disabled={pending || result?.uncertain} onClick={onReset}>Reset saved cart</button>` 与 `<CartFeedbackView pending result />`；输出与抽取前 `cart-contents.tsx` 的内联 markup 逐字节一致，`CartFeedbackView` 是抽取前 `CartFeedback` 的等价实现（同样的 `div[aria-live="polite"][aria-atomic="true"].cart-feedback`、同样的 `role="status"`/`role="alert"` 分支、pending 优先于 result、uncertain 时的 `/cart` 重载链接）。View 只导入 `./cart-feedback-view`（运行时）与 `./public-model-contract`（type-only），不依赖 mutation hook、router、navigator、fetch、env 或 `@/lib/` 平台层；`ResetCartView` 与 `ResetCartViewProps` 由 default theme index 导出。`components/cart-contents.tsx` 保留 `ResetCart` 为客户端 controller：`onReset` 精确派发 `{ action: "reset" }`，pending/uncertain 门控与反馈优先级不变，命名导出 `ResetCart` 仍被 `app/cart/page.tsx` 与 `app/checkout/page.tsx`（reset-control slot）消费。该 View 是**中性功能占位 UI，不是最终品牌/UI 设计**。

专项 `theme-boundary.test.mjs` **229/229**、根 `npm test` **Backend 27/27、Storefront 229/229** 通过；根 lint/typecheck、隔离纯占位 Compose config、`env -i` 显式 PATH/HOME 与 4 个公开占位变量下完整 production build 均 exit 0；`git diff --check` 及未跟踪文件尾随空白扫描通过。未做浏览器、hydration、视觉、live Medusa、multisite、支付或订单验证；本轮未启动服务、读取真实 env/凭据或调用外部 API。本次只更新文档并执行最终 diff/status/空白检查，不重跑上述门禁、不改源码/env/CLAUDE、不暂存、提交或推送，保留历史计数与其他工作区改动。

### Cart/Checkout 页面级 header 展示层拆分验证（2026-11-29，本次复核）

ready-state 的 Cart 与 Checkout 页面 header JSX 已委托静态 default theme `CartPageHeaderView` / `CheckoutPageHeaderView`；两者无 props、同步导出，精确保留原文案、markup 与 classes。路由仍拥有数据读取、恢复分支、metadata/dynamic、`StoreLayout` 及客户端 controller，ready 分支仅委托展示，不代表最终品牌/UI 设计。专项主题边界 **89/89**、Storefront **226/226**、Backend **4 套件/27 项**通过；根 lint、typecheck、隔离 Compose 配置、占位公开变量 production build、`git diff --check` 与未跟踪文件尾随空白检查均通过。未做浏览器、hydration、视觉或 live Medusa 验证；multisite、支付/订单和生产限制保持不变。本次只更新文档，不重跑门禁、启动服务、读取真实 env/凭据或调用外部 API。

### ProductImage 展示层抽取验证（2026-11-30，独立复核报告）

`ProductImageView` 负责安全输入后的图片/占位展示；`ProductImage` controller 保留 `safeImageUrl` URL policy、`failedSrc`、浏览器 `onError` 转换、兼容入口及加载/referrer 行为契约。只有已验证 URL 到达 View，图片属性、占位可访问性、eager/lazy、`no-referrer` 与失败 fallback 未变。`VariantPicker` 仍是独立客户端交互岛，购物车、目录和商品详情行为未变。该边界是**中性功能 placeholder/media 展示层，不是最终品牌/UI 设计**。

主题/目录测试 **99/99**、根测试 **230/230**（Backend 27）通过；lint、typecheck、隔离 placeholder-only Compose config、隔离公开环境完整 build、`git diff --check` 与未跟踪文件空白检查通过。未做浏览器、图片实际加载、hydration 或视觉验证；本轮未启动服务、provider、真实环境或调用外部 API。本次仅更新文档并执行最终 diff/status/空白检查，不重跑门禁、不改源码/env/CLAUDE、不提交或推送。


docker compose -f infra/local/compose.yaml ps
curl -fsS http://127.0.0.1:9000/health
# 运行时 publishable key 配好后再验商品页，不能只看 HTTP 200。
curl -fsS http://127.0.0.1:8000/store
curl -fsS http://127.0.0.1:8000/store/test-product
docker compose -f infra/local/compose.yaml stop
```

服务端口：

- Backend/Admin/API：`127.0.0.1:9000` → 容器 `9000`
- Storefront：`127.0.0.1:8000`
- PostgreSQL：`127.0.0.1:55432`
- Redis：`127.0.0.1:56379`

Compose 会先运行一次性 `migrate` 服务，成功后才启动 Backend Server、Worker 和 Storefront。PostgreSQL 与 Redis 使用本地命名卷；停止服务时不要使用 `docker compose down -v`。迁移只创建 schema，不会自动创建管理员和业务数据。当前 Storefront Dockerfile 执行 `next dev`，不代表生产启动或生产镜像流水线已建立。

本地 PostgreSQL URL 使用 `sslmode=disable`，只适用于本地明文开发容器。托管 PostgreSQL/staging/production 必须按实际服务商要求配置 TLS 和 pooled endpoint。

### 本地 bootstrap 与运行时配置

1. 确认迁移成功、Backend 健康，先用本地 Admin 初始化流程创建管理员。`bootstrap-local.ts` 要求该管理员已存在；它按 `LOCAL_ADMIN_EMAIL` 查找，未设置时使用代码中的本地测试默认邮箱。自定义管理员时，需向 bootstrap 进程显式传入匹配的 `LOCAL_ADMIN_EMAIL`，不要把真实邮箱或密码写入命令示例/源码。
2. 对现有本地管理员及默认本地配置，执行已存在的 workspace 脚本（仅限本地测试数据库）：

   ```bash
   docker compose -f infra/local/compose.yaml exec -T backend-server \
     npm run bootstrap:local --workspace=@b2c/backend
   ```

   脚本幂等创建/复用 USD Store、含 `us` 的 Region、Sales Channel、库存位置、渠道关联的 Publishable API Key 和已发布测试商品，并创建/复用本地 shipping fixture（见下节）。新建测试商品为 USD 10、SKU `TEST-001`、Size `One Size`、库存 10；复用现有商品/库存时不会强制重置为这些初始值。该脚本不启用 Stripe，也不是生产初始化脚本。运行验收已连续执行两次并确认 fixture 记录幂等存在，真实 Storefront 选择 Standard Shipping 后页面以 Items subtotal (before tax)、Shipping、Estimated total reported by store 显示 USD 10.00、USD 5.00、USD 15.00，刷新/复用 cookie 后保持；无效 option ID 被安全拒绝且已选配送方式与金额不变。
3. key 不打印到日志，而是写入执行进程所在容器的受保护文件，默认 `/tmp/local-publishable-key`（可用 `LOCAL_PUBLISHABLE_KEY_FILE` 改路径）。通过受保护的本地设置流程读取并注入 `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY`，不要输出实际值、放进 shell 历史、提交文件或截图。本页不提供真实 key。
4. Compose 从启动它的环境读取 `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY`；缺失时的 `replace-after-local-admin-setup` 不是可用 key。注入后需重新创建 Storefront 容器才会更新进程环境：

   ```bash
   docker compose -f infra/local/compose.yaml up -d --force-recreate storefront
   ```

   `apps/storefront/.env.local` 不会自动成为 Compose 的变量来源；本机 Next.js 开发与 Compose 的环境作用域要分开处理。不要修改或提交真实环境文件来共享配置。

店面运行时环境边界见 `apps/storefront/src/lib/store.ts`、共享 `medusa-http.ts`、购物车 `cart-server.ts` / `cart-policy.ts` 和 `.env.example`：

| 变量 | 作用与约束 |
| --- | --- |
| `NEXT_PUBLIC_MEDUSA_BACKEND_URL` | 本机可用 Backend 地址，示例 `http://localhost:9000`。 |
| `MEDUSA_BACKEND_URL_INTERNAL` | 可选、仅服务端优先覆盖。Compose 注入 `http://backend-server:9000`；宿主机开发应留空，不能照搬 Docker 主机名。 |
| `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY` | 运行时使用实际本地 publishable key；构建占位值不能访问 Store API。当前商品客户端组件不接收此值。 |
| `NEXT_PUBLIC_DEFAULT_REGION` | 两位国家代码，如 `us`，不是 Region ID；服务端查询真实 Region，商品请求附带 `region_id` 和 `country_code`，创建 cart 同时设置该国家的 shipping address，保存 cart 必须匹配国家/Region/币种。 |
| `MEDUSA_SALES_CHANNEL_ID` | 可选服务端渠道 ID；当 key 关联多个渠道时必须选择它授权的一个渠道，否则 Medusa 库存计算会失败。当前 Compose 未透传该可选变量，本地 bootstrap 应使用单渠道 key；多渠道场景需另行显式配置服务环境，不能仅在宿主机 export 就假定容器收到。 |
| `NEXT_PUBLIC_BASE_URL` | 运行时购物车 Origin/cookie 策略；本地 `http://localhost:8000`，生产必须 `https://`。仅允许无账号、query/hash、非根路径的基础 URL；HTTP 仅允许 `localhost`、`127.0.0.1`、`[::1]`。浏览器 origin 必须精确匹配配置（scheme/host/port），不能混用 localhost/127.0.0.1。 |

服务端通过 `Reflect.get(process.env, …)` 运行时读取商品/购物车连接配置及 base URL，避免 Next.js 固化构建占位值。共享 transport 优先内部 Backend 地址，发送 `x-publishable-api-key`、不缓存并限制超时；公开模型及安全错误不包含 cart 身份、凭据、内部 URL 或后端诊断。不要使用 Admin secret key 替代 publishable key。购物车写入不自动重试。

## 访客购物车功能与运行时约束

- `/store/[handle]` 可将当前选中、已定价且可购买的变体加入真实 Medusa cart；`/cart` 显示真实单价、行小计/估算行合计，以及 Medusa 返回并由店面投影的 **Items subtotal (before tax)**、**Shipping**、discount、tax 和 **Estimated total reported by store**。Items subtotal 使用 `item_subtotal`；`cart.subtotal` 是 Medusa 的 subtotal 字段，选择配送后可能包含配送金额，不能替代 Items subtotal。金额为主单位；缺失金额不编造。运费未选择，税费与库存仍可能变化，不承诺免费运费或最终订单总额。
- 数量更新接受整数 1–99，移除是单独操作；Medusa 决定真实可用库存及数量相关价格。加入时复核发布、渠道可见、完整规格、价格及已有同变体合计数量；增加已有行也重新核验商品/变体可见性，减少/移除不要求重新购买资格。
- 创建 cart 使用当前国家、Region、币种及可选渠道；读取/写入保存 cart 必须匹配这些上下文。未显式指定渠道时，通过商品渠道校验确认保存渠道仍被当前 key 授权（空目录有效），不能只依赖 Medusa 的 cart retrieval/line-write 授权。上游失败不放行写入或自动清 cookie。
- 浏览器身份来自 `medusa_guest_cart` cookie：HttpOnly、SameSite=Lax、Path=/、Max-Age 30 天，不来自请求 JSON 或客户端公开 cart 模型。本地 HTTP loopback cookie 不带 Secure，即使 Next 是 production mode；HTTPS cookie 带 Secure，部署生产应使用精确匹配的 HTTPS base URL。有效期配置已离线检查，不等于真实 30 天留存已测试。
- `POST /api/cart` 要求配置的精确 Origin、JSON 和同源 Fetch Metadata（若存在），校验有界输入及行归属。非 loopback HTTP 被明确拒绝；不通过伪造 Host/forwarded headers、Origin 重写或放宽 CSRF 来支持接口 IP 访问。
- 缺失、已完成或不兼容的保存 cart 要用户显式 reset，不静默新建/转移商品。Reset 只清当前浏览器 cookie，不删除远端 cart、订单；即使 Backend/Region 不可用仍可 reset，但仍要求有效的 base URL/Origin。
- 所有浏览器变更控件共享 origin-wide exclusive Web Lock；pending 时禁用，其他标签竞争操作被拒绝而非排队/重放。无 Web Locks（需安全上下文或 localhost）则不发送写入；这不是服务端或分布式锁。结果不确定时先打开/刷新 `/cart` 核对，不重复提交。
- `/checkout` 从 `/cart` 进入；购物车估金额与配送投影继续遵循上述约束，完整地址/邮箱、配送、动态支付方式、Manual Payment 下单和订单确认边界见下方“结账与 Manual Payment 订单闭环”。无购物车数量徽标，当前仍为中性功能 UI，非最终品牌设计。

### 购物车运行证据与验收状态

**production Storefront HTTP 集成已通过（运行报告，非浏览器 QA）：** 所有变更均走 `POST /api/cart`，精确 localhost Origin 与隔离 cookie；没有直接对 Medusa 执行 cart 写入。`/cart` SSR 和只读 Medusa 查询交叉确认以下结果：

1. USD 10、SKU `TEST-001`、库存 10 的测试商品成功加入真实 cart，响应设置 HttpOnly、SameSite=Lax、HTTP 本地 non-Secure cookie。
2. 刷新和重新打开 HTTP cookie 会话保留原 cart/行；数量 1 → 3 → 2，行及 cart 金额 $10 → $30 → $20；增加到 11 被拒，仍为 2/$20。
3. 无效数量、缺失/不存在的变体、错误 Origin、跨站请求被拒；更新/移除另一隔离 cart 的行被拒且两边均未变化。
4. 移除后为空，SSR 显示空 cart；不存在的保存 cart 要显式 reset，reset 清 cookie 而不删除远端记录。
5. 22 张受保护业务表（含商品、价格、库存、预留、订单、支付、通知）前后只读哈希相同，原商品/库存保持不变。运行结束时保留两个自有本地一次性空 cart，后续已精确软删除，见下文清理重试结果；真实身份仅留在受保护清单，不在文档输出。
6. 无 checkout、支付、订单完成、邮件或 R2 操作；复用容器配置中外部邮件/R2 凭据被禁用。未修改真实环境文件或 Backend 源码。HTTP 会话复开不等于浏览器重启/cookie 交互已验证；折扣、税费和 live provider 场景也未覆盖。

**宿主机购物车手动验收：用户报告通过（2026-11-25）。** 在提供 Windows localhost 访问说明和清单后，用户回复“测试完成没问题”。清单范围为选中变体加购、数量 1 → 3 → 2 对应 $10 → $30 → $20、刷新/新标签持久性、尝试 11 件库存拒绝、删除后为空。此为整体手动验收通过，不是代理亲自观察浏览器，也不拆成逐项已证实结果；没有截图、Console 或 DevTools 证据，不要求重做本轮验收。与前序商品媒体验收分开记录。

**购物车轮清理重试已完成（2026-11-25，保存证据及独立只读复核）。** 受保护最终状态为 `cleanup_complete`，无待处理的 cart 删除或 Windows 映射清理项；数据库卷和原有业务数据保留。宿主机手动验收仍为用户报告通过，不因停止预览要求重做。这里的完成指精确软删除及停服/映射清理，不是物理清空数据库或移除保留资源。

- **进程与监听：** 重试仅临时启动既有 PostgreSQL、Redis，完成后均停止；未启动 Backend Server/Worker 或预览。本次只读检查未发现项目 Node/Next 进程，Linux `8000`、`9000`、`55432`、`56379` 均无监听；自有 production Next 和 WSL TCP forwarder 保持停止，预览链接不再是运行入口。
- **Docker 留存：** Backend Server、Worker、PostgreSQL、Redis、迁移容器均为 `exited`。5 个容器身份、原网络身份及卷挂载与清理前受保护快照一致，2 个命名卷均存在；未执行 `down`、`rm`、`prune` 或卷删除。停止容器不等于删除数据。
- **原有数据（保存证据，不是实时数据库复验）：** 独立核对历史运行清单中前后 22 张受保护业务表数量/哈希一致；本次重试状态另记录原 Test Product、变体、价格和库存相关记录在操作前后均与保留基线逐项一致，仍为 USD 10、SKU `TEST-001`、库存 10。本次文档复核未连接数据库，重试前后不变依据保存的验证记录，不把卷存在单独视为数据不变证明。
- **两个空测试 cart 均已精确软删除：** 原自有清单与恢复快照中的两个唯一目标匹配，删除前为空、未完成，历史行无活动记录；重试记录确认无订单、支付、库存预留及其他不允许的关联，仅通过 Medusa Cart Module 的 `softDeleteCarts` 处理这两个精确目标。两个目标各自的验证均为普通服务查询不可见、数据库保留行 `deleted_at` 已设置。属于软删除（逻辑删除），**非物理清除**，保留行及受保护恢复材料仍在。先前权限拒绝属于历史，本次重试无新的权限拒绝。
- **重试入口与临时文件：** 首次执行在入口加载前因模块导入错误失败，未发生数据变更；修正临时脚本后执行成功、退出码 `0`。重试记录确认临时脚本已移除。历史 harness/forwarder 脚本、日志及维护输入的清理事实不变，未泛化清理目录；商品媒体六份验收/清理证据仍保留。
- **受保护状态保留：** `.claude/cart-runtime/cleanup-status.json` 保存最新脱敏状态，连同 `manifest.json`、`cleanup-recovery.json` 作为追溯/恢复材料保留；本次确认均为 `0600`、目录 `0700`，由 Git 忽略。不要输出 cart 身份、凭据或恢复清单内容，也不要重跑已删除的生命周期 harness。
- **Windows 转发已移除：** 用户明确报告已手动删除；本次另通过只读注册表检查确认 `127.0.0.1:8000` 对应规则不存在。删除动作由用户完成，代理仅直接确认当前缺失状态，未修改任何 Windows 网络配置。
- **剩余验收证据边界（不是要求重做已通过的验收）：** 规格清空、hydration、pending/disabled、跨标签 Web Locks/不支持提示、响应式、Console、浏览器重启及生产 HTTPS Secure 行为没有独立验证；整体反馈不自动证明这些项目。

以上质量/HTTP 结果来自实现、复核及运行报告。前序清理重试执行了精确软删除并临时启动/停止既有 PostgreSQL、Redis；本次独立复核仅核对进程、端口、容器/卷/网络、Windows 注册表及保存证据并更新本页与 `README.md`，未重跑测试、lint、typecheck、build，未重启服务、执行 cart 写入、重复删除、浏览器或外部服务验证。重试及本次复核均无外部邮件、支付或 R2 操作；未修改源码、真实环境、依赖、`CLAUDE.md` 或 Git 历史，未 commit/push；不将历史报告表述为本次新执行。

### Windows 宿主机 localhost 连通与映射清理

**历史连通证据：** 初次 Windows localhost 请求失败时没有匹配的 portproxy 规则，PowerShell 非管理员；代理没有创建 Windows 映射，也没有提权/UAC、修改防火墙或 `.wslconfig`。随后本轮自有 Node TCP forwarder 仅绑定 WSL eth0 并转发到 Next 的 loopback 端口，逐字节转发、不改 Host/Origin、不记录请求体。Linux 和 Windows 对转发目标、保留 localhost Host 的 GET 均返回真实商品/购物车页面；无 cookie 的空 JSON POST 返回预期 400，无有效 cart 动作。用户随后报告购物车手动验收通过，不据此推断逐项浏览器行为或映射创建者。

**最终清理结果：** Linux forwarder、Next 及四服务均停止，forwarder 脚本/状态/日志的历史清理已完成。先前仍在的 localhost `8000` portproxy 规则，用户现明确报告已手动删除；本次通过 Windows PowerShell 只读检查 `HKLM\SYSTEM\CurrentControlSet\Services\PortProxy\v4tov4\tcp`，确认值名 `127.0.0.1/8000` 不存在。用户手动删除与代理直接只读验证是不同证据；代理没有执行 Windows 删除、提权或网络配置修改。

该项无需再执行删除命令，不为验证重启服务、不重新添加映射、不改其他规则。保留资源及恢复材料不属于待删除项；旧验收链接不是当前运行入口。

## 结账与 Manual Payment 订单闭环：实现、验证与边界

`/cart` 链接到 `/checkout`；Storefront 通过 HttpOnly cart cookie 和严格同源的 `/api/checkout` 处理变更，不把 cart 身份交给客户端，也不绕过 Storefront 直接写 Medusa。Manual Payment 阶段一已经打通订单完成，但**不等于在线收款**。

### 实现范围

- **地址与邮箱：** 服务端只接受允许的地址/邮箱字段，校验字段类型、长度、控制字符、邮箱格式和国家代码，并确认国家与真实 Region 一致；支持把同一地址作为 billing address，通过 Medusa cart API 保存邮箱、地址和 billing address。邮箱是订单通知和访客订单的必要字段。
- **真实 shipping option：** 从 Medusa 加载真实 shipping options 并做安全投影；选择前由服务端重新确认选项属于当前 cart 和 Region，再通过真实 API 持久化 shipping method。金额按 Medusa 主货币单位和实际币种显示为估算值，不虚构免费或 Standard Shipping 选项。
- **动态支付方式：** Storefront 从 `GET /store/payment-providers?region_id=...` 动态读取当前 Region 已启用 provider，并只向主题传安全模型的 `{id,label,description,supported}`。当前 `pp_system_default` 诚实显示为 **Pay later / Bank transfer** 与“下单后邮件发送付款说明”；未知 provider 显示为暂不可用，不写成在线支付。
- **完整下单链路：** `/api/checkout/orders` 仅接受同源 JSON `{providerId}`，从 HttpOnly cart cookie 读取 cart；服务端重新校验邮箱、地址、配送、库存、provider 白名单和 payment session，再执行 create/reuse payment collection → init session（已有匹配 active session 时跳过）→ complete cart。成功只返回固定 `/checkout/confirmation` 跳转，由 route 设置短期 HttpOnly `medusa_guest_order`（path `/checkout`）并清除 cart cookie。
- **确认页与隐私：** `/checkout/confirmation` 为动态、noindex/nofollow、no-referrer；只从 HttpOnly order cookie 经 server-only API 读取订单，展示 display order number、Item subtotal、Shipping、Tax、Discount、Order total、行项目和配送方式；内部 order ID、邮箱、地址、payment collection/session 不进入 URL/客户端公开模型。
- **幂等与错误：** 客户端继续使用共享 Web Lock `medusa-guest-cart-mutation`、`useRef` 和 disabled/`aria-busy` 双门控，不自动重试。同一已完成 cart 的 `complete` 重试由 Medusa per-cart lock + `order_cart` 关系返回同一订单，不重复建单；取消/失败/超时保留 cookie 供同 cart 对账。库存不足、支付拒绝、地址缺失、配置和后端错误分别映射安全文案与状态码。

### 离线测试与构建证据

根 lint、typecheck、`npm test`、`npm run compose:config` 和占位公开配置下的完整 build 通过；离线门槛为 Backend **42**（7 suites，含 Admin 图片类型/大小/数量和 Region 回读校验）与 Storefront **265**。测试覆盖地址/邮箱严格校验、Region/country 边界、shipping option 投影与归属、payment provider 动态白名单、payment collection/session 严格投影、complete union、同 cart 重试、库存不足、确认页隐私投影/404/noindex、Web Locks、不自动重试及 Medusa 2.23 validator 合约。生产模板/发布/备份脚本的离线验证见 `docs/production-deployment.md`。

### 真实本地闭环验收（2026-12-21）

真实本地栈（PostgreSQL、Redis、Backend Server/Worker、Storefront）上使用 Playwright Chromium、Admin HTTP API 和 Resend 兼容本地测试收件箱完成：

1. **浏览器下单：** 完整 Playwright **6/6 passed**（既有 5 项 + 新增 `e2e/manual-payment.spec.ts`）。真实商品加购 → 邮箱/地址保存 → Standard Shipping USD 5.00 → 选择 Pay later / Bank transfer → Place order → `/checkout/confirmation`；确认页显示订单号、Items subtotal USD 10.00、Shipping USD 5.00、Order total USD 15.00、Standard Shipping 和 Test Product，且不显示邮箱/地址。快速双击提交只产生一次 `/api/checkout/orders` 请求。
2. **Admin 收款与履约：** 真实订单生成后 `status: pending`、`payment_status: authorized`；Admin API `POST /admin/payments/:id/capture` 后 `payment_status: captured`、collection `completed`；随后 `POST /admin/orders/:id/fulfillments` 成功，订单 `fulfillment_status: fulfilled`、订单行 fulfilled quantity 为 1，TEST-001 stocked/reserved/available 从 10/1/9 变为 9/0/9。
3. **Resend 邮件：** 注入一次性 `RESEND_API_KEY`、`RESEND_FROM_EMAIL` 和 `RESEND_API_URL`，由 Worker 使用真实 Resend adapter 向本地 `scripts/resend-test-inbox.mjs` 投递。捕获到 `Order 1 confirmed` 与 `Your order 1 has shipped`；修复 Medusa `BigNumber` 总额识别后，后续确认邮件正文包含 `Total: USD 15.00`，`notification` 表每个 `order.placed` / `order.fulfillment_created` 幂等键各 1 条 success。
4. **幂等与 cart 失效：** 对真实已完成 cart 再次执行 `complete` 返回 HTTP 200、同一 `order.id`，订单数量不变且不新增 `order.placed` 通知；对已完成 cart 更新邮箱返回 HTTP 400 `invalid_data`，证明原 cart 不能复用。
5. **库存竞争：** 两个 guest cart 分别持有 8 件与 1 件 TEST-001；后一个 cart 先完成并占用库存后，前一个通过 Storefront `/api/checkout/orders` 提交返回 HTTP 409 安全提示（“Some items are no longer available…”），未调用 complete、未生成订单，`order_cart` 无该失败 cart 的订单记录。

### 边界与限制

- Manual Provider 不实际在线扣款；Admin capture 是线下收款确认步骤，订单完成后初始 payment status 是 `authorized`，不是 `captured`。
- Stripe/Elements、在线卡确认、webhook、客户账户、订单历史、取消/退款界面和最终品牌 UI 仍未实现。
- 本次验收创建了本地测试订单、cart 和测试通知；本地卷和业务数据按项目约束保留，临时管理员已软删除，临时 Resend 收件箱/凭据不写入仓库。真实外部 Resend 收件箱投递仍需站长提供可发信账号与收件地址。

## SEO、公开政策页面与本地运行证据

- **robots/sitemap：** `/robots.txt` 允许公开页面并禁止 `/cart`、`/checkout`、`/api/`；`/sitemap.xml` 列出 `/`、`/store`、`/shipping`、`/returns` 及当前可见商品详情，无 origin 时返回空列表而不猜测主机名，Backend 不可用时至少保留静态公开路由。两者均为 `force-dynamic`，build 中保持 `ƒ`。
- **商品结构化数据：** 详情页输出产品 JSON-LD，价格/币种来自真实 Region 变体价格，availability 映射 `InStock`/`OutOfStock`/`BackOrder`；无价格时不生成 offer。Open Graph 的 `product:price:amount`、`product:price:currency`、`product:availability` 通过 `metadata.other` 输出（inline `<meta property>` 会被 Next.js 丢弃，本轮已修正并加回归测试）。缺失商品或区域保持 noindex。
- **政策页面：** `/shipping` 读取 Region metadata 的 allowlist 键（`shipping_rate`、`shipping_service`、`transit_days_min`/`max`、`tax_inclusive` 等），只做安全投影。无 shipping metadata 的 USD 本地政策使用已批准值：**USD 5.00 flat、standard service、5-7 days、tax not included**；其它币种或无效 metadata 显示 **not published**。`/returns` 只有存在有效 `return_window_days` 时才发布，否则显示 **not published**，不猜测退货期限/费用。
- **本轮真实本地 HTTP 观察：** `/robots.txt`、`/sitemap.xml`（含 `http://127.0.0.1:8000/store/test-product`）、`/shipping`、`/returns`、`/store`、`/store/test-product` 均 HTTP 200；商品 JSON-LD 价格 `10.00`、币种 `USD`、`InStock` 有效。未做浏览器视觉/hydration/Console 验证。
- **当前 Storefront 证据：** 离线测试 Storefront **265**、Backend **42**，真实本地 Playwright **6/6**，lint、typecheck 与 production build 通过；历史 HTTP 观察保留，当前本地服务状态以 `npm run local:acceptance -- status` 为准。

## 商品列表/详情：功能与实际验证

当前界面是中性响应式功能界面，**最终 UI/品牌视觉设计单独推进**，不属于本轮商品功能已完成的声明。

- `/store`：当前渠道可见的已发布商品，每页 12 件，有界分页、空目录及超页提示，列表链接到详情。
- `/store/[handle]`：真实标题、纯文本描述、图片/无图占位、按区域的变体价格、规格选择、SKU、库存/缺货/允许预订状态。Medusa v2 金额以主单位显示，不额外除以 100；商品页不报价最终税费和运费。
- 成功查询且无匹配商品调用 `notFound()`；配置/授权错误、国家未配置 Region、Backend 不可用分别显示安全提示，不伪装成 404 或空列表。
- 图片 URL 仅允许无内嵌用户名/密码的 HTTP(S)，浏览器直接加载，图片不携带 Store API key；没有服务端通配图片代理。`ProductImage` 用 `onError` 显示占位，源码阅读/SSR 不等于浏览器已加载或已验证失败事件。

### 前序真实本地 HTTP/SSR 结果（历史证据）

以下来自前序运行验证报告，不是浏览器 QA，也不是当前预览状态；当时使用单独启动的 **production Storefront build**（端口 8010）和真实本地 Medusa，不是 Compose 的 Next.js 开发进程：

1. Compose 受控迁移先成功，Server 健康、Worker 持续运行，幂等 bootstrap 成功。
2. Store API 返回一个已发布测试商品：USD 10、库存 10、SKU `TEST-001`、Size `One Size`、无图片。
3. `/store` 和 `/store/test-product` 返回 HTTP 200，出现真实商品/链接、`$10.00`、US/USD 区域、正确库存和初始 `One Size` 选中状态；无描述/图片时显示真实缺省提示。
4. 不存在的商品返回 404 和 `noindex`。自定义 not-found 文案及返回列表链接存在于 Next.js hydration payload；初始 HTML 是错误壳，不能声称浏览器最终页面已验证。
5. `/store?page=2` 显示诚实的空页提示及返回导航；页码 0 回退第一页；首页链接到 `/store`。
6. 响应未泄漏实际 publishable key、构建占位 key 或内部 Docker 主机名；停止 Backend 后，列表和详情都显示 `Catalog temporarily unavailable`，不暴露连接细节。

该次前序验证显式禁用外部 Resend/R2，未上传文件、支付或进行外部账号操作，真实 `.env` 文件未改动。

### 本轮商品媒体验证与独立复核（2026-11-25）

**媒体轮结束时状态：媒体 workflow/关联/HTTP 验证通过；宿主机手动验收按用户报告通过，清理重试已完成、当轮预览已停止。** 本节及后续媒体清理记录为历史证据；当前购物车预览另见上节。前述 8010 无图联调是历史验证；媒体轮预览使用 **127.0.0.1:8000**，外部 R2 被用于一张专用合成图片，不能描述为媒体轮“禁用 R2、无上传”。没有邮件、订单或支付操作。

运行代理报告的真实操作与结果（文档复核不重复上传或访问 R2）：

1. 复用并启动原 PostgreSQL、Redis、Backend Server/Worker 容器，没有重建/删除容器、网络或卷；原一次性迁移容器成功退出 `0`。
2. 通过独立 `medusa exec` 调用 Medusa File workflow 和已配置的 R2 provider，上传专用合成 PNG。匿名公开 GET 为 `200` / `image/png`，下载字节与本地 PNG 一致。
3. 保存原商品媒体快照后，只修改本地 `test-product` 的 `images` 和 `thumbnail`；Store API 确认关联，列表/详情 SSR 中均出现测试图片 `<img>`。原商品仍为 USD 10、库存 10、SKU `TEST-001`、Size `One Size`，未改变其变体结构。
4. 创建独立、可撤销的双变体验收商品，Small USD 11 / Medium USD 17、不同 `QA-S-…` / `QA-M-…` SKU，均关闭库存管理。Store API 确认数据，但不是浏览器切换事件证据。
5. 响应及 19 个客户端 JS 文件检查未发现实际 key、构建占位 key 或内部 Backend hostname。根 `npm test` 为 Backend 20/20、Storefront 44/44。

独立只读复核确认：Linux 回环 `8000` 由 PID `81232` 的 production `next-server` 监听，工作目录是本仓库 Storefront；列表、原商品详情和双变体详情均为商品页面（非配置错误页），列表与原详情含相同图片 URL 的 `<img>`，原详情包含 `$10.00`、`TEST-001`、`One Size`，双变体详情有 Small/Medium 选项。空分页 HTTP 200、独立缺失商品 HTTP 404，Backend `/health` 200；四个服务容器运行，迁移容器退出 `0`。独立重跑 Storefront 离线测试 44/44 通过。

**覆盖边界：** 前序运行验证无业务源码/测试变更，未重跑 lint/typecheck/build，预览复用已有 production build。本次仅更新验收文档，未重跑任何质量命令；Backend 20 + Storefront 44 通过为前序证据。既有纯函数测试覆盖规格匹配、初始选择、图片 URL 过滤，不覆盖 React 事件或 hydration；没有新增“规格修复”或交互回归测试。上传使用受控 workflow 回退，不是 Admin HTTP multipart 认证上传接口；运行代理报告缺少管理员凭据，原 Backend 容器未启用 R2 上传配置且现已停止，因此不能据此声称 Admin 上传可用。本轮清理最终记录另有专用对象删除后 provider 读取 `NoSuchKey / HTTP 404` 的证据，不借用此前独立 File smoke test 的删除结果。

### 宿主机浏览器验收清单（用户报告通过）

**2026-11-25 用户原话：“已测试完成 没有问题”。** 此反馈发生在提供商品图片、Test Product 规格选择、双变体 `$11` / `$17` 切换、空分页及 404 的宿主机浏览器入口后，记录为用户报告的手动验收通过，不表示代理亲自观察浏览器，也不表示每项断言或 DevTools 检查均已完成。代理没有可操作的浏览器，未取得截图、Console 或 DevTools 证据；不将整体反馈拆成逐项已证实结果。

以下保留原入口与验收标准供追溯，**不是逐项通过记录，也不是要求重新验收或保证入口永久可用**。媒体轮预览/proxy 在该轮清理后停止，当时 `8000` 无监听；后续购物车 preview 重新使用该端口。QA 双变体商品及专用图片已按最终记录删除，原商品媒体已恢复为空。以下入口与图片、双变体操作描述均是验收时的历史状态，不代表当前内容；本次未重新验证宿主机映射/浏览器可达性。不要为了重做媒体验收重启服务、公开暴露 Backend 或改为无保护的公网监听。

| 入口 | 用户操作与通过标准 |
| --- | --- |
| [列表](http://localhost:8000/store) | Test Product 卡片显示蓝黄棋盘格，点击进详情、返回列表及刷新均正常。 |
| [原商品详情](http://localhost:8000/store/test-product) | 图片实际可见，DevTools 中图片 `naturalWidth > 0`；Size 从 `One Size` 清空为 `Select size` 后，**规格状态区**显示选择提示并隐藏其 SKU/变体价格，重新选择后恢复 `$10.00`、`TEST-001` 和库存状态。页面上方商品汇总价格保留是预期行为。 |
| [双变体详情](http://localhost:8000/store/qa-variants-cc1ce128-a60f-4cec-bbe5-1d7fec820bab) | 初始要求选择规格；Small/Medium 来回切换，规格状态区分别为 `$11.00` / `$17.00`、不同 `QA-S-…` / `QA-M-…` SKU 和 `In stock`；清空后回到提示。 |
| [空分页](http://localhost:8000/store?page=2) | 显示空页提示及返回导航。 |
| [缺失商品](http://localhost:8000/store/qa-missing-cc1ce128-a60f-4cec-bbe5-1d7fec820bab) | 确认浏览器最终呈现自定义 404 及返回列表链接，而不只是在 hydration payload 中出现文案。 |

- DevTools 临时阻断棋盘格图片请求并刷新，确认 `No image available`；解除阻断并**再次刷新**后恢复图片。只解除阻断不会自动重置组件已记录的失败状态。
- 在 375、768、1440 宽度检查无水平溢出、图片布局正常；用键盘操作链接和规格选择，确认焦点可见。
- Console 检查 hydration/运行错误，记录导航、刷新、选择及图片失败/恢复情况；人为阻断引起的网络失败是预期，不与未阻断时的异常混淆。
- 如后续补充逐项证据，可记录浏览器/宽度、通过项目和失败现象；截图或 Console 文本须避免包含 key、真实账号和受保护文件。上述补充项未因本次整体反馈自动标记为已执行。

### 当前留存与回滚边界

本节保留**商品媒体轮结束时**的清理/复核事实。后续购物车轮曾重启服务，现也已完成清理重试；当前停止状态、cart 软删除及 Windows 映射清理以上文购物车节为准。媒体恢复和专用 QA 商品/图片删除的完成事实不变。

**媒体轮清理重试已完成（2026-11-25）：** 受保护最终状态为 `cleanup-complete`，该次重试无新的权限拒绝。先前媒体清理被拒的记录已被成功结果取代，不要求用户重复口头授权。以下“本次”仅指媒体清理文档轮的保存证据及当时实际只读检查：未重启服务、查询实时数据库、访问 R2 或重试被拒动作。

- **恢复/数据库证据（保存记录核对）：** 原商品清理前后 ID 与原清单一致，清理后媒体精确匹配原清单的 `thumbnail=null`、`images=[]`。排除媒体及 `updated_at` 后，前后商品快照业务字段一致；最终记录与清理状态中的业务哈希相同，记录原商品仍为 SKU `TEST-001`、USD 10、库存 10、1 个变体。管理员、认证、Store、Region、渠道、API Key、库存等 13 张受保护表的清理前、清理后、清理状态与最终记录的数量/内容哈希均一致。服务已停止，这不是实时数据库复验。
- **删除证据（保存记录核对）：** QA 商品清理前快照的精确 ID、handle 与清单一致；最终状态记录精确删除后 ID、handle 均无活动记录。专用 PNG 的单对象删除通过 File Module 配置的 provider 完成，最终记录明确保存删除后读取 `NoSuchKey / HTTP 404` 的结果，不仅凭删除调用成功判断，也不借用先前 smoke test。本次未重新访问 R2 或实时查询 QA 商品。
- **实际进程/端口复核：** `/proc` 检查 PID `81232`、`96055` 均不存在，TCP `8000`、`9000`、`55432`、`56379` 均无监听。预览及 proxy 已停止，未重新请求商品页、健康接口或检查宿主机浏览器。
- **实际 Docker 复核：** PostgreSQL、Redis、Backend Server、Worker 四个容器均为 `exited`，容器 ID 与清理前基础设施快照一致；迁移容器仍为 `exited`、退出码 `0`。五个容器保留，`b2c-medusa-local_default` 网络 ID 未变。命名卷 `b2c-medusa-local_postgres-data`、`b2c-medusa-local_redis-data` 均存在，名称、driver、创建时间与最终证据一致，仍分别挂载到原 PostgreSQL/Redis 容器。未删除容器、网络或数据卷；卷留存本身不替代业务数据核验。
- **恢复材料保留：** `.claude/acceptance/` 中 `cleanup.json`、`cleanup-status.json`、`cleanup-before.json`、`cleanup-after.json`、`cleanup-infrastructure-before.json`、`cleanup-final-status.json` 六份证据均存在，权限 `0600`、父目录 `0700`，由 Git 忽略。独立核对最终清单列出的 8 个临时文件均已不存在：`fixture.png`、`storefront-private.log`、`wsl-storefront-proxy.cjs`、`wsl-storefront-proxy.log`、`wsl-storefront-proxy-state.json`、`finalize-acceptance.ts`、`cleanup-launcher.cjs`、`cleanup-verify-readonly.cjs`。不要打印、截图、发送或提交受保护恢复清单及快照中的凭据或对象 URL。
- 清理报告记录未新增上传、发邮件、支付、commit/push，未修改源码或真实 `.env`；前序媒体上传事实不变。本次只读复核及文档更新没有上述运行操作；仅修改本页与 `README.md`，未重跑测试、lint/typecheck/build。bootstrap key 默认留在已停止的 Backend 容器内 `/tmp/local-publishable-key`，本次未读取或回显其值。

### 商品目录与详情页官方 DTC 临时适配（2026-11-30，stage 5 已验证）

`CatalogView` 增加官方 DTC starter 方向的临时目录结构：标题/计数、响应式媒体 wrapper、卡片层级、编码详情链接和分页 variants。`ProductDetailView` 增加商品标题 ARIA labeling；面包屑、图库、`ProductImage`、`VariantPicker`、SKU/库存/预订状态及安全文本仍保持原行为。共享 CSS 增加 4/3/2/1 列目录断点、卡片比例与 hover/focus、分页、详情双栏/图库比例、移动堆叠和 reduced-motion 规则，并将目录标题样式限定在目录页面，避免影响 Cart/Checkout。此适配仍是临时 placeholder UI，不是最终品牌设计。

Controller/Adapter、路由与安全边界未变：真实目录获取、动态渲染、SEO/metadata、canonical/JSON-LD、Region/country 投影、Medusa 主单位金额、variants、图片 URL controller 的安全过滤与失败 fallback 均保留。专项主题 **96/96**、根测试 **233/233**（Backend 27、Storefront 233）、lint、typecheck、隔离 Compose config、占位公开变量 production build、`git diff --check` 与未跟踪文件空白扫描均通过。该阶段未做浏览器视觉/多 viewport 或 live product E2E，实际远程图片加载和失败行为仍由静态/controller 测试覆盖；最终品牌 UI、支付/订单、production/staging 和 multisite/runtime theme switching 继续等待。本次仅更新文档，未启动服务或重跑门禁。
- **媒体轮与购物车轮均无待重试的上述清理阻塞：** 两个空 cart 已精确软删除（非物理清除），Windows 规则由用户手动删除且经只读检查确认不存在，服务均已停止。Admin HTTP multipart 认证上传及媒体集成回归仍未验证，不因清理成功而变为已完成。未来新的运行或清理动作仍须遵守权限系统并重新核验精确目标；不移除保留容器、网络或 PostgreSQL/Redis 数据卷。

### 后续工作

商品媒体宿主机手动验收已按用户报告通过，该轮受控清理及保存证据核对完成，不要求重复口头授权或重做媒体验收。后续补齐 Admin HTTP multipart 认证上传验证及商品媒体集成回归测试。访客购物车已实现，Storefront 离线测试（该历史轮门禁 135 个）及真实 production Storefront HTTP 集成通过；购物车宿主机手动验收也已按用户报告“测试完成没问题”通过（非代理浏览器逐项证明）。购物车轮清理重试已完成：两个空 cart 精确软删除（非物理清除），Windows localhost 转发由用户手动移除并经只读注册表确认不存在；预览、forwarder 和服务停止，数据库卷与原有数据保留。结账基础流程已实现，地址收集/更新和 Standard Shipping USD 5.00 选择的本地 HTTP 联调通过，页面以 Items subtotal (before tax)、Shipping、Estimated total reported by store 显示 USD 10.00、USD 5.00、USD 15.00 且刷新后保持；非法 option 被拒绝且已选配送与金额不变；支付采集、Stripe、订单提交、最终购买及 checkout 浏览器 E2E 仍未实现/验证；现有通知模板/订阅器不代表下单已打通。**Stripe 测试支付暂缓接入**，最终 UI 单独设计，不增加搜索。任何新运行或清理仍须遵守权限系统。

## 从本地开发到 GitHub、Docker 和发布

- 本地 Docker 已可构建 Backend、Worker 和 Storefront，并先执行一次性 migration；这是本地联调，不代表已有生产流水线。
- 首次基线已提交并推送到 `origin`/`main`（提交 `da134d4`，71 个文件）。源码版本管理与正式发布准备度分开判断，不必等全部业务功能或最终 UI。
- CI 管线经 PR #1 合入 `main`（合并提交 `1d7cf47`）：PR 首次 Quality 运行 1m40s 通过，`main` push 的 Quality 与 Publish images 也都成功。
- CI 已建立：`.github/workflows/quality.yml` 在 PR、`main` push 和可复用调用时执行 `npm ci`、Compose 配置校验、lint、typecheck、`npm test` 和完整构建，只使用公开占位构建变量，不读取真实凭据。
- **历史发布记录：** 旧的 `.github/workflows/publish.yml` 与 SHA/main 标签流程已由独立 backend candidate、latest promotion 和 Storefront workflow 取代。当前包名、私有状态及 Instabox digest 验收见文档顶部和 `docs/production-deployment.md`；历史 SHA 标签和摘要仅保留为当时证据。
- 已补 `read:packages` 权限，并用该权限从 GHCR 拉取这两个 SHA 标签镜像做真实启动验证：Backend 镜像从空库迁移成功、`/health` 与 Admin 返回 200；Storefront 镜像 `/store`、`/cart` 返回 200 且以非 root `node` 用户运行。验证用的临时容器、网络、镜像已清理，本地 `docker logout ghcr.io` 已执行，未推送新镜像。
- Storefront Dockerfile 现为多阶段：Compose 使用 `development` target 保持 `next dev`，GHCR 使用 `production` target 运行 `next start`。生产阶段以非 root `node` 用户运行，构建不需要真实环境变量。
- 本地已用清洁 Git 上下文实际构建并启动过两个镜像：Storefront 生产镜像 `/store`、`/cart` 返回 200，Backend 不可达时显示安全提示；Backend 镜像从空库迁移成功、`/health` 与 Admin 均返回 200。测试容器、网络和临时镜像已清理，未推送任何镜像。
- 历史记录时，staging/production 仍需 Caddy、独立环境注入和备份恢复验证。当前 Instabox 隔离验收已覆盖 Caddy 回环 HTTP、私有镜像拉取和数据库备份恢复，公网及后续待办见本文件顶部和 `docs/production-deployment.md`。本地 Compose 仍不代表生产部署。

### Cart 官方 DTC 临时视觉适配（2026-12-01，已验证）

Cart View 采用官方 DTC starter 方向的临时 presentation：媒体框、行层级、价格/数量/移除控件、summary/sidebar、空购物车 CTA、feedback/reset 展示、移动端堆叠与 reduced-motion。`CartContents`/`useCartMutation`、cookie/Origin、Web Locks、mutation callbacks、pending/uncertain 门控、恢复行为、`ProductImage`/`ResetCart`/`CartFeedback` 边界与金额语义均未改变；未修改 API、支付、订单或业务规则。Focused Cart/theme/amount tests **106 passed, 0 failed**；根测试 **233 passed, 0 failed**；根 lint、typecheck、隔离 Compose config、占位公开变量完整 build、`git diff --check` 与未跟踪文件空白扫描均通过。未做浏览器视觉、hydration、responsive interaction 或 live Cart E2E；Stripe/payment/order、最终 UI、production/staging 与 multisite 继续等待。本次只更新文档，未启动服务、改源码/env/CLAUDE、提交或推送。

### Checkout 官方 DTC 临时视觉适配（2026-12-01，历史快照）

该历史快照记录 Manual Payment 接入前的 Checkout presentation。`apps/storefront/src/themes/default/checkout-view.tsx` 与 `app/globals.css` 增加官方 DTC starter 方向的临时 Checkout presentation：响应式双栏布局与移动端堆叠、地址/配送/支付/订单摘要卡片、字段尺寸与 focus/disabled 状态、shipping radio、商品行与层级化合计，以及 sticky summary。`tests/theme-boundary.test.mjs` 增加 intentional checkout selector/markup assertions。该适配仍是临时 UI baseline，不是最终品牌设计。

当时平台与交互边界：`CheckoutForm` 拥有客户端状态和 mutation；地址 allowlist/长度与 autocomplete 约束、shipping option ownership、乐观选择与失败 rollback、pending/uncertain disabled 状态、major-unit totals/tax labels、安全 private projection、单一 shell、dynamic/noindex metadata、Payment unavailable/waiting 和不创建 payment/order 的行为均保持不变。该阶段尚未接入 Manual Payment；当前行为以上方 2026-12-21 验收记录为准。

该历史阶段证据：focused checkout/theme/totals **106 passed, 0 failed**；完整测试 **233 Storefront + 27 Backend** 通过；根 lint、typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 隔离 Compose configuration、占位公开配置下完整 Backend/Storefront build、`git diff --check` 与未跟踪文件 whitespace scan 均通过。当时无浏览器或 live Checkout E2E，Payment unavailable/waiting 不创建订单；当前 Manual Payment 验收见 2026-12-21 记录。

### 真实本地 Checkout 地址/配送浏览器 E2E（2026-12-01，Manual Payment 前历史快照）

当前源码已重建并运行真实本地栈：Backend healthy、Worker、PostgreSQL、Redis、Storefront。使用 Playwright bundled Chromium `159.0.8154.6`、隔离 `browser.newContext()`，`e2e/checkout.spec.ts` 单 spec **1 passed, 0 failed**（约 10.6 秒）。断言覆盖 `/store` HTTP 200、真实 Test Product 加购、进入 `/checkout`、地址填写和保存、`Standard Shipping` USD 5.00、Items subtotal USD 10.00、Estimated total USD 15.00；刷新后配送方式和金额保持；`Payment unavailable` 为 disabled。收集的 page errors 与非资源 console errors 均为 0，且未发生匹配 `payment|session|order|complete` 的请求。finally 通过 UI 移除商品并清理 cookies、localStorage、sessionStorage；不生成 trace/video。真实数据为已发布 Test Product（SKU `TEST-001`、USD 10.00、库存 10）与本地 Standard Shipping fixture（USD 5.00）。

完整 Playwright 套件结果为 **4 passed, 1 failed / 5 tests**；失败是既有 `e2e/catalog-cart.spec.ts` 期待 ARIA role `region`，而当前主题实际渲染 `complementary`，错误快照中的金额仍正确（Items subtotal USD 10.00、Estimated total USD 10.00），不是 Checkout 流程失败。该测试在移除商品前失败，finally 仅清 cookies，可能遗留一个本地匿名测试购物车；未做广泛清理。服务保持运行。以上不等于 Stripe/payment/order completion，也不覆盖最终视觉、多 viewport、hydration 或完整浏览器 QA；未调用 Stripe、订单完成、邮件或 R2。


### 真实本地 Checkout/Playwright 复跑记录（2026-12-01）

完整 Chromium Playwright 套件共 **5 tests，5 passed，0 failed**：`browser-runtime.spec.ts` 1、`app-smoke.spec.ts` 2、`catalog-cart.spec.ts` 1、`checkout.spec.ts` 1。`catalog-cart.spec.ts` 使用当前可访问的 `complementary` Cart summary landmark（不再使用过时的 `region` selector），teardown 前 best-effort 移除 cart line，并清理 cookies、localStorage、sessionStorage。诊断断言中的 page errors 与非资源 console errors 均为 0；Storefront typecheck、lint 与 `git diff --check` 通过。此前失败运行可能遗留的 disposable 匿名 cart 无法识别，未按 ID 删除，未做广泛数据库清理。未启动或停止服务，未读取或打印 key。Checkout E2E、支付/订单完成、Stripe、最终 UI、production/staging 与 multisite 仍按既有边界分别处理。

### Shipping/Returns 官方 DTC 临时视觉适配（2026-12-01，已验证）

`ShippingView`、`ReturnsView` 与共享 `PolicyShell` 采用官方 DTC starter 方向的临时 policy presentation：heading hierarchy、`aria-labelledby`、区域 metadata、语义化 policy card rows、响应式堆叠、focus-safe back link 与 policy spacing。仅改变主题 presentation；policy resolver、Region projection/error branches、动态渲染、metadata、`getStore`、`StoreLayout` 与 `/shipping`/`/returns` route/controller 边界保持不变。USD fallback 精确保持 `$5.00`、standard service、`5-7 days`、taxes not included；returns optional fields、unpublished states、safe escaping 与既有规则不变。

专项 theme tests **96 passed, 0 failed**；根测试 **Backend 27、Storefront 233**；根 lint、typecheck、隔离 Compose config、占位公开变量下完整 root build、`git diff --check` 与未跟踪文件尾随空白扫描均通过。未做 policy 浏览器 E2E、视觉/hydration 或 live HTTP/Medusa 验证；Stripe/payment/order、最终 UI、production/staging 与 multisite/runtime theme switching 仍等待。本次仅更新文档，未改源码/env/CLAUDE、未启动服务或重跑门禁、未 commit/push。
