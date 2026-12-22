# 项目详细进度快照

记录时间：2026-12-22（UTC）。当前源码基线为 `b4fa35b`。下方较早日期的记录保留历史验证语境，不代表最新状态或已发布状态。

## 镜像发布、生产模板与 Admin 媒体上传（2026-12-22）

- **后端独立发布：** `release-backend.yml` 发布手动、不可覆盖候选，`promote-backend.yml` 只在验收后把同一 digest 推到 `latest`，`publish-storefront.yml` 独立发布。Instabox 使用的私有包为 `ghcr.io/wxylkxyzz/medusa-backend-private` 与 `ghcr.io/wxylkxyzz/medusa-storefront-private`，按 digest 拉取通过；原公开包仍保留，`latest` 未推进。
- **生产模板：** `infra/production/compose.yaml` 包含 Postgres、Redis、一次性迁移、Backend Server/Worker、外部 Storefront 镜像和 Caddy 自动 HTTPS；只有 Caddy 对外端口、DB/Redis 内部网络、日志轮转、迁移门控和 HTTPS CORS；`validate-config.mjs` 校验必填环境与占位符；`.env.example` 记录环境变量；`docs/production-deployment.md` 记录 30 分钟上线、升级与回滚。
- **空库修复：** `b4fa35b` 修复 Region 创建返回空 countries 数组时误报 US 国家未关联的问题。新空库首次和重复 bootstrap 均确认 US Region、US 国家和 `pp_system_default` 关联各一条。Instabox 复验通过只读挂载注入本地修复脚本，当前已验收镜像尚未包含修复，新候选以 `b4fa35b` 或其后继提交构建。
- **镜像与站点数据边界：** 后端发行镜像默认不含本地 fixtures。`bootstrap:site` 从只读挂载执行部署方 seed。Instabox 空库迁移成功。API `/health`、Admin `/app`、Storefront `/store` 经 Caddy 主机回环 HTTP 为 200，未验证公网 HTTPS。`api.nivo.cc.cd`、`assets.nivo.cc.cd` 未解析，DNS 未切换。
- **备份与恢复：** Instabox 数据库备份上传至私有 `medusa-backup` 桶 `acceptance-20261222/` 前缀，通过校验后在无网络独立 PostgreSQL 恢复成功，检查到 151 张用户表。尚未核对代表性商品、订单及关联，也未完成 timer、生命周期和告警配置。
- **Admin 媒体上传：** Instabox Admin 上传真实 R2、商品关联、Admin 回显与 Storefront SSR 图片 URL 通过；未登录 401、伪装文件 400。公开媒体域名和浏览器实际图片加载未验证。此前通过 `cdn.xelora.cc.cd` 的本地 R2 验收是另一项证据。
- **测试结果：** 最近 Backend 离线测试 **42**、Storefront **265**；Playwright **6/6** 为此前结果。空库修复后 Backend lint/typecheck 与 diff 检查通过。
- **剩余上线工作：** 发布包含国家校验的后端镜像并以它从全新空卷复验；配置 DNS 后验公网 HTTPS 与媒体域名；完成私有包匿名拒绝核对、每日备份/30 天生命周期/失败告警、恢复后商品订单核验、正式 seed/邮件、30 分钟首次上线计时与非空站点升级回滚。Stripe/Elements、在线卡 webhook、账户、搜索和最终品牌 UI 仍待后续。

## Manual Payment 与订单闭环（2026-12-21）

- **后端：** Medusa 2.23 默认注册内置 Manual Provider `pp_system_default`；`bootstrap-local` 幂等保留已有 providers 并关联 US/USD Region，返回 `payment_provider_id`。Resend 模板修复 `BigNumber` 总额识别，订单确认邮件渲染订单号与总额；`RESEND_API_URL` 可经运行环境指向本地 Resend 兼容测试收件箱。
- **Storefront：** Checkout 采集必需邮箱、地址和配送方式，动态加载当前 Region 的已启用支付方式；Manual 显示为 `Pay later / Bank transfer`。新增同源 `/api/checkout/orders`，从 HttpOnly cart cookie 创建/复用 payment collection、初始化 session、complete cart；成功后设置短期 HttpOnly `medusa_guest_order` 并清除 cart cookie，跳转 `/checkout/confirmation`。
- **确认与幂等：** `/checkout/confirmation` 为动态/noindex/no-referrer，仅用 HttpOnly order cookie 读取公开订单投影，展示订单号、金额、配送方式和行项目；不暴露内部 order ID、邮箱、地址或 payment session。提交使用共享 Web Lock、ref/disabled/aria-busy 双门控，不自动重试；同一已完成 cart 的 complete 重试返回同一订单。
- **真实本地验收：** 6 项 Playwright 全部通过（含新增 Manual Payment 下单）；Admin API capture 后 `payment_status: captured`，fulfillment 后 `fulfillment_status: fulfilled`；库存与预留按 Medusa 默认流程变化；Resend 测试收件箱捕获订单确认和发货邮件；重复 complete 不新增订单或 `order.placed` 通知；库存竞争失败返回安全 409 且不建单。离线测试为 Backend 42 + Storefront 265。
- **仍未实现或待正式上线：** Stripe/Elements、在线卡确认与 webhook、客户账户、搜索、最终品牌 UI、公网 HTTPS 与正式媒体域名验收、恢复数据核对、备份 timer/告警、30 分钟首次上线计时、非空站点升级回滚和生产依赖审计处置。Instabox 私有镜像、回环 Caddy、R2 上传和备份隔离恢复结果见本文顶部当前状态。

## Storefront Architecture Freeze V1

本轮已实现单一静态 `default` presentation boundary，准确范围为静态首页 HomeView + shell + catalog + product detail + 商品嵌套 ProductNotFoundView + 全局 404 占位基线 GlobalNotFoundView + Cart + Checkout + 既有 cart/checkout loading 边界展示 + Shipping/Returns presentation View + tokens + 严格 type-only public contract。默认主题 descriptor/layout、`home-view.tsx`、`CatalogView`、`ProductDetailView`、`product-not-found-view.tsx`、`global-not-found-view.tsx`、`cart-view.tsx`、`checkout-view.tsx`、`shipping-view.tsx`、`returns-view.tsx`、共享 `policy-shell.tsx`、tokens 与 contract 位于 `apps/storefront/src/themes/default/`；`/store` Controller 继续负责分页、真实 Store 查询和错误状态，详情路由保留动态渲染、数据获取、错误、404、metadata、canonical URL 与 JSON-LD。全局未匹配 URL 由 `apps/storefront/src/app/not-found.tsx` 处理，它只组合 `DefaultThemeLayout` + `GlobalNotFoundView`，是占位/基线功能实现，不是最终品牌/UI 设计；商品专属嵌套 not-found 仍是独立的另一条边界。`app/cart/page.tsx` 仍拥有服务端读取与恢复分支；`CartContents` / `useCartMutation` 保持客户端交互控制器。Checkout 中 `CheckoutForm` 保留 client interaction controller，负责地址/配送状态、mutations、乐观配送选择与 mutation 失败回滚；default theme `CheckoutView` 是 presentational UI。服务端 `/checkout` controller 仍加载状态并处理 recovery 分支；无活动购物车与空购物车视觉分支委托 default theme 的 `CheckoutNoActiveCartView` / `CheckoutEmptyCartView`；Cart/Checkout unavailable 与 saved-cart issue markup 也现委托主题 Views。安全错误映射与 issue 判定仍由路由/controller 拥有；Cart `ResetCart` 客户端 mutation 由 controller 提供为 ReactNode slot；警告文案、按钮与反馈展示现委托 default theme `ResetCartView`，`ResetCart`/`useCartMutation` 仍负责 reset mutation、Web Locks、pending/uncertain 门控与 router refresh。服务读取、分支优先级/顺序、retry/link 语义、metadata、dynamic 和 `StoreLayout` 不变，ready `CheckoutForm` 与 Cart normal ready View 未变。Adapter/API、金额语义、cookie/Origin、Web Locks、mutation、安全和 SEO 边界仍属于平台/客户端交互代码。

- `ProductImage` 仍为兼容客户端岛；`VariantPicker` controller 仍是客户端交互岛，展示层已拆分为 `apps/storefront/src/themes/default/variant-picker-view.tsx`。View 负责商品选项/变体/购买状态及 placeholder markup；controller 仍负责选择状态、匹配/可用性、购买规则、add mutation、pending/uncertain 门控和客户端边界。该 UI 是中性功能 placeholder，不是最终品牌/UI 设计；ProductDetailView 集成与 public props 未变。Cart 和 Checkout 的服务端恢复与交互控制并未迁入主题；Checkout View 的抽取不实现支付/订单功能。这不是全站 UI-only 替换、多站点部署、运行时主题切换、独立发布或最终品牌视觉的证明。

- 仓库：`/home/ubuntu/Medusa`；当前分支 `main`，基线 HEAD `39ace3f`。本轮 theme boundary 与文档/测试改动尚未 commit 或 push。
- 当前未提交范围为 Storefront 样式、首页 `app/page.tsx` 与 `HomeView`、`/store` 目录/详情页面、嵌套 not-found 及 layout、全局 `app/not-found.tsx` 与 `GlobalNotFoundView`、默认主题（含商品专属 404/全局 404 占位/Cart/Checkout/Shipping/Returns 展示 View）、`/shipping`/`/returns` 路由与 `PolicyNotice`、`CartContents`/`cart-mutation.tsx`/`cart-feedback.tsx`/`CheckoutForm`、主题与金额展示测试及四份文档；`LICENSE`/`NOTICE` 已在基线内，不列为本轮未提交改动。此次整理仅编辑 `README.md`、本页、`docs/local-development.md` 和 `docs/storefront-platform-architecture.md`，保留既有改动，未改 CLAUDE、源码、环境、CI、Git 历史或服务。
- 结账基础流程、shipping fixture、SEO/政策页面和相关测试已包含在 `39ace3f` 基线；本轮仅增加默认主题 presentation boundary 及对应文档/组件静态渲染与边界测试，未回退既有业务改动。
- `LICENSE` 为本项目 MIT License，版权年份为 2026、版权方为 `WxylkxyZz`。
- `NOTICE` 说明有限改编 `medusajs/dtc-starter`（MIT，参考提交 `edd0c1c1`）的 shipping seed data shape、sitemap/robots、product structured data 和 region policy model；这些概念已按本项目 Next.js 15 与本地约定修改，不是 wholesale copy。

### Checkout 展示层抽取历史质量结果（2026-11-28，前序 204 项报告）

- Checkout presentation extraction verified and corrected. `CheckoutForm` remains the client interaction controller; it retains optimistic shipping-option selection and rollback on mutation failure. The default theme `CheckoutView` is presentational UI; server `/checkout` controller still loads state and handles recovery.
- `totals-display.test.mjs` removed a duplicate mock and now renders the actual extracted `CheckoutView`. `theme-boundary.test.mjs` adds actual Checkout controller/View boundary and interaction coverage.
- Root tests: **204 passed** (Backend **27**, Storefront **177**). Lint, typecheck, Compose configuration, placeholder production build, and `git diff --check` passed.
- Warnings are limited to existing Node module-type warnings, fake Redis during backend build, and Jest force-exit notice.
- This does not claim browser E2E or hydration validation. Stripe/payment collection/session, order submission, cart completion, and final purchase remain unimplemented. Policy Views and actual multisite were still pending in that report.
- This documentation pass updates only four docs, does not rerun checks or start services, changes no source/env/CLAUDE/git history, and makes no commit/push.

### Cart/Checkout 恢复展示层抽取验证（2026-11-28，独立复核报告）

- Cart/Checkout service-unavailable 与 saved-cart issue markup 委托 default theme views；安全错误映射和 issue 决策仍由 controller 拥有。Cart 'ResetCart' client mutation 仍由 controller 以 ReactNode slot 提供。retry/link 语义、branch ordering、metadata、dynamic、'StoreLayout' 不变；Checkout no-cart/empty/normal presentation 已抽取，Cart normal ready View 不变。
- Focused theme/cart/checkout tests **88/88** 通过（Storefront **216** 项的子集）；根测试 Backend **4 suites/27 tests**、Storefront **216/216** 通过。根 lint、typecheck、隔离 Compose config、占位公开变量完整根 build、diff 与未跟踪文件 whitespace checks 通过。
- 未做浏览器、hydration、视觉或 live Medusa 验证；保留 Node 'MODULE_TYPELESS_PACKAGE_JSON'、Backend experimental VM modules 警告和 fake Redis build 提示。

### CatalogNotice 展示层抽取验证（2026-11-29，独立复核报告）

- **实现与边界：** `apps/storefront/src/themes/default/catalog-notice-view.tsx` 提供同步、无 import 的 `CatalogNoticeView`，只接收 `title`、`message`、`retryHref` 三个纯字符串，保留抽取前 markup 的逐字节输出。它是**中性功能占位展示**，不是最终 UI/品牌设计。`components/catalog-notice.tsx` 仍保留 `error: unknown`、`CatalogError` 分类、安全 `catalogErrorMessage` 映射，并只传安全展示 props；路由/controller 继续拥有错误处理与分页感知/编码重试 URL。
- **复核与门禁：** 根 `npm test` 为 Backend **4 套件/27 项**、Storefront **225/225**；主题专项 **88/88** 是 Storefront 子集，不重复累加。根 lint/typecheck、隔离占位 Compose 配置校验、公开占位完整根 build、`git diff --check` 与未跟踪文件尾随空白检查均通过；报告记录 Compose 无 stderr、build 无警告。既有 Node module-type、Backend VM Modules 等非阻断提示保留。
- **限制与操作：** 未做浏览器、hydration、视觉或 live Medusa 验证；不代表最终 UI、全站 UI-only、多站点、运行时主题切换、支付/订单或生产能力完成。本次仅更新四份文档并执行最终 diff/status/未跟踪文件空白检查，不重跑门禁、启动服务、改源码/env/CLAUDE、暂存、提交或推送。



### CartFeedback 展示层抽取最新质量结果（2026-11-30，独立复核报告）

- `apps/storefront/src/themes/default/cart-feedback-view.tsx` 现拥有纯 pending/result/uncertain 反馈展示，markup 与抽取前逐字节一致；pending 优先于陈旧 result，uncertain 重载链接在 pending 时隐藏，消息按 React 文本渲染。View 仅 type-only 导入 `MutationResult`，不导入 mutation hook、router、fetch、`@/lib/` 或平台层。
- `components/cart-feedback.tsx` 是薄客户端兼容再导出，`useCartMutation` hook body 未变；Cart `ResetCart`、`VariantPicker` 与 Web Locks/mutation 行为仍在主题之外，`CartFeedback` 命名导出身份保持。该实现是**中性功能占位 UI，不是最终品牌/UI 设计**。
- 专项主题 **91/91**、根 `npm test` **228/228** 通过；根 lint/typecheck、隔离 Compose config、不可达 Backend 下完整 production build 均 exit 0；`git diff --check` 与全部 30 个未跟踪文件尾随空白检查通过。
- 未做浏览器、hydration、视觉、live Medusa、multisite、支付或订单验证；未启动服务、读取真实 env/凭据或调用外部 API。本次仅更新四份文档并执行最终 diff/status/空白检查，不重跑门禁、不改源码/env/CLAUDE、不暂存、提交或推送；保留其他既有工作区改动和历史阶段计数。

### ResetCart 展示层抽取最新质量结果（2026-11-30，独立复核报告）

- `apps/storefront/src/themes/default/reset-cart-view.tsx` 现拥有 warning、reset button 与 `CartFeedbackView` 的纯展示，输出与抽取前 `cart-contents.tsx` 内联 markup 逐字节一致；仅导入展示组件与 type-only public contract，无 mutation、router、navigator、fetch、env 或平台导入。该实现是**中性功能占位 UI，不是最终品牌/UI 设计**。
- `ResetCart` 保留为客户端 controller，精确派发 `{ action: "reset" }`；`useCartMutation` 仍负责 reset mutation、Web Locks、pending/uncertain 门控与 router refresh，反馈 pending 优先级和 uncertain reload 语义不变。
- 专项主题 **229/229**、根 `npm test` **Backend 27/27、Storefront 229/229** 通过；根 lint/typecheck、隔离 Compose config、占位公开变量下完整 production build、`git diff --check` 与未跟踪文件尾随空白检查均 exit 0。
- 未做浏览器、hydration、视觉、live Medusa、multisite、支付或订单验证；未启动服务、读取真实 env/凭据或调用外部 API。本次仅更新四份文档并执行最终 diff/status/空白检查，不重跑门禁、不改源码/env/CLAUDE、不暂存、提交或推送；保留其他既有工作区改动和历史阶段计数。

### Cart/Checkout 页面级 header 展示层拆分最新质量结果（2026-11-29，本次复核）

- ready-state 的 Cart 与 Checkout 页面 header JSX 委托 default theme `CartPageHeaderView` / `CheckoutPageHeaderView`；两者无 props、同步导出，精确保留原文案、markup 与 classes。
- 路由继续拥有数据读取、恢复分支、metadata/dynamic、`StoreLayout` 与客户端 controller；ready 分支仅委托展示，不代表最终品牌/UI 设计。
- 专项主题边界 **89/89**、Storefront **226/226**、Backend **4 套件/27 项**通过；根 lint/typecheck、隔离 Compose 配置、占位公开变量 production build、`git diff --check` 与未跟踪文件尾随空白检查通过。
- 未做浏览器、hydration、视觉、live Medusa、multisite、支付或订单验证；未启动服务、读取真实 env/凭据或调用外部 API。

### Checkout 无活动/空购物车展示拆分最新质量结果（2026-11-28，独立复核报告）

- **实现与边界：** 仅将 `/checkout` 无活动购物车与空购物车 JSX 提取为 default theme `CheckoutNoActiveCartView` / `CheckoutEmptyCartView`（`checkout-no-active-cart-view.tsx` / `checkout-empty-cart-view.tsx`），经主题入口导出。View 同步、无参数、只依赖 `next/link`，保留文案、标签、classes、`/store` 与 `/cart` 链接及单一 `StoreLayout`。路由仍负责服务获取/读取及异常捕获 → saved-cart issue → null cart → empty lines → ready `CheckoutForm` 的优先级、issue/error 恢复、metadata 与 dynamic；ready 表单不变，unavailable 与 saved-cart recovery 展示片段仍内联。
- **通过门禁：** 专项主题 **77/77**（新增 7 项），根 `npm test` Backend **4 套件/27 项**、Storefront **214/214**，共 **241 项**，0 失败/跳过；77 项是 Storefront 子集，不重复累加。根 lint/typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 与 `env -i` 纯占位 Compose `config --quiet`、`env -i` 显式 PATH/HOME 和公开占位完整 Backend/Storefront 根 build 均 exit 0；`git diff --check` 与全部未跟踪文件尾随空白检查通过。实际路由/View 测试覆盖精确 HTML、单一壳层、全部 issue 对 null/空/有商品 cart 的优先级、服务获取/读取两种异常和 ready 表单，独立复核未发现缺陷，无需修复源码。
- **提示/限制：** 测试保留 Node `MODULE_TYPELESS_PACKAGE_JSON` 警告；构建有正常遥测与未配 Redis 时 fake Redis 提示。未做浏览器、hydration、视觉或 live HTTP/Medusa 验证，未启动服务或调用外部 API；不能推导全站 UI-only、多站点、运行时主题切换或支付/订单完成。
- **文档步骤：** 上述为前序实现/独立复核证据；此次只更新四份文档并执行 diff/status/空白检查，不重跑测试/lint/typecheck/build/Compose，不改源码/env/CLAUDE、启动服务、暂存、提交或推送。其他既有工作区改动和历史阶段计数保留。`document-release` 加载器执行权限不足，未修改权限或配置。

### 全局 404 占位基线质量结果（2026-11-28，独立复核报告）

- **实现与边界：** 新增 `apps/storefront/src/app/not-found.tsx`，只组合 `DefaultThemeLayout` + `GlobalNotFoundView`；`apps/storefront/src/themes/default/global-not-found-view.tsx` 由默认主题入口导出。View 是静态 `section.notice`，含 "Page not found" 标题、说明文案和两个链接（`/store` 为 `.button`，`/` 为 "Back to home"），不访问平台层、运行环境、metadata、`notFound()` 或 `next/navigation`。全局 404 是**占位/基线**功能实现，不是最终品牌或 UI 设计；商品专属嵌套 not-found（`ProductNotFoundView`，继承 `/store` layout 唯一外壳）仍是独立边界，路由/平台边界继续拥有 404 处理。
- **通过门禁：** 根 `npm test` 为 Backend **4 套件/27 项**、Storefront **220 项**（主题专项 **83 项**，为 Storefront 子集，不重复累加），0 失败/取消/跳过。根 lint/typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 与 `env -i` 纯占位 Compose `config --quiet`、`env -i` 显式 PATH/HOME 与公开占位完整根 build 均 exit 0，构建路由表包含 `○ /_not-found`。`git diff --check` 与全部未跟踪文件尾随空白检查通过。非阻断提示：Node `MODULE_TYPELESS_PACKAGE_JSON`、Backend 实验性 VM Modules 与 Jest forceExit、构建 fake Redis。
- **证据限制：** 未做浏览器、真实 HTTP 404 状态、hydration、视觉或 live Medusa 验证；历史“初始 HTML 为 Next 错误壳、自定义文案只存在于 hydration payload”的观察未重新验证，限制依旧。商品专属 404 章节“未新增全局 `app/not-found.tsx`”保留为该阶段历史事实；该章节 **203/203** 等前序计数保持为历史结果。
- **本次文档操作：** 仅更新四份文档并执行 `git diff --check`/status 与未跟踪文件尾随空白检查，不重跑门禁/服务，不改源码/env/CLAUDE，不暂存、提交或推送，保留其他既有改动。

### Cart/Checkout loading 展示层拆分历史质量结果（2026-11-28，前序复核）

- **实现：** 两个既有 `app/cart/loading.tsx`、`app/checkout/loading.tsx` 同步、无参数委托静态 default theme 导出的 `CartLoadingView` / `CheckoutLoadingView`。保留原 JSX、精确文案/Unicode 省略号、独立 `main.store-shell[aria-busy="true"]`、单一 h1 与 `p[role=status]`；View 无 props、无显式运行时导入。未添加共享布局、客户端依赖、全局 loading、额外边界或 skeleton，mutation pending 反馈不变。
- **实际门禁：** 专项主题 **70/70**（新增 4 项，已含在 Storefront），根 Backend **4 套件/27 项**、Storefront **207/207**，共 **234 项**，0 失败/取消/跳过。根 lint/typecheck、`env -i`/独立 HOME/`COMPOSE_DISABLE_ENV_FILE=1`/纯占位 Compose 校验、隔离 PATH/HOME 与公开占位完整 Backend/Admin/Storefront 根 build（不可达 Backend `http://127.0.0.1:9`）均 exit 0。diff 和 17 个未跟踪源码/测试文件尾随空白检查通过。
- **非阻断提示：** Node module-type/实验 VM Modules、Jest forceExit、构建 fake Redis、遥测说明与 npm 更新通知；`build-check` 加载器权限不足，直接完成门禁，未改权限/配置。
- **限制与操作：** 是否显示 loading 取决于 suspension/navigation，不保证每次请求可见；未验证浏览器、Suspense streaming、hydration、视觉或真实 Medusa，不代表全站主题化。未读取真实 env/凭据、启动服务、调用 live API/provider、改 CSS/controller/依赖/env/CLAUDE、暂存、提交或推送。复核无需修复源码，更新四份文档并保留其他既有改动；前序验证次数/结论保持为历史。

### 商品专属 404 展示层拆分历史质量结果（2026-11-28，独立复核报告）

- **实现与边界：** 新增同步、无 props 的 `apps/storefront/src/themes/default/product-not-found-view.tsx`，默认主题入口导出 `ProductNotFoundView`；`app/store/[handle]/not-found.tsx` 只同步委托该 View。保留原 `section.notice`、文案、class 与 `/store` 链接，View 不包含 shell/main，继承实际 `/store` layout 的唯一外壳。主题只负责商品嵌套 not-found 展示；平台仍只在已发布商品查询成功但为空后，在上游 catch 外调用一次 `notFound()`，上游错误继续显示安全 `CatalogNotice`，metadata 行为不变。本次抽取未修改商品 `page.tsx`；该文件已有工作区改动不属于此增量。没有新增全局 `app/not-found.tsx`，未匹配 URL 仍使用 Next fallback。
- **通过门禁：** 根 `npm test`：Backend **27/27**、Storefront **203/203**，0 失败/跳过；专项主题边界 **66/66** 已包含在 Storefront 203 项中，不重复累加。根 lint/typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 与 `env -i` 隔离环境下 Compose 配置校验、`env -i` 与公开占位配置下完整根 build、`git diff --check` 及未跟踪文件尾随空白检查均通过。Node `MODULE_TYPELESS_PACKAGE_JSON` 警告保留，未为此修改 package.json。
- **证据限制：** 精确静态 HTML、实际导出/路由委托、单一壳层和成功空结果/错误/metadata 测试不证明真实 Next HTTP 状态、初始 HTML 404 呈现、hydration 或浏览器视觉。前序真实 Medusa 的自定义 404 文案/链接只确认存在于 hydration payload，初始 HTML 是 Next 错误壳的历史观察仍保留（见本地开发文档），本次抽取未重新验证或消除该限制。恢复分支、全站 UI-only 替换、多站点、运行时主题切换、独立部署与生产能力仍未完成；Stripe/payment/order 仍暂缓或未实现。
- **本次文档操作：** 以上来自实现及独立复核报告；本次只更新四份文档并执行 `git diff --check`/status 与未跟踪文件尾随空白检查，未重跑测试/build/Compose、启动服务、改源码/env/CLAUDE、暂存、提交或推送，保留历史证据和其他既有改动。

### 首页展示层拆分历史质量结果（2026-11-28，独立复核报告）

- **实现：** 原首页 JSX 原样迁移至 `apps/storefront/src/themes/default/home-view.tsx`，除函数名外源码一致，默认主题入口导出 `HomeView`；根 `app/page.tsx` 同步、无参数地返回 `<HomeView />`。View 无 props，唯一显式运行时依赖为 `next/link`。保留独立 `main.page-shell`、单一 main/h1、文案、链接、classes 与 `aria-labelledby`；不使用 `DefaultThemeLayout` 或 `StoreLayout`，不引入嵌套 main。根布局、metadata、既有 CSS 和其他路由/controller/platform 边界不变。
- **当前通过：** 根 `npm test`：Backend **4 套件/27 项**、Storefront **200 项**通过，0 失败/取消/跳过；主题边界 **63 项**（新增首页 3 项、既有 60 项）是 Storefront 子集，不能重复累加。实际 React 静态渲染、空 props 路由委托、同步无参数声明、源码导入和编译后运行时依赖断言通过，独立复核无需修复。
- **门禁：** 根 lint/typecheck 均通过；`env -i`、独立 HOME、`COMPOSE_DISABLE_ENV_FILE=1` 与纯占位配置下 Compose `config --quiet` 通过，未启动服务；`env -i`、隔离 PATH/HOME 与公开占位变量下完整 Backend/Admin/Storefront 根 build 通过，首页保持静态生成。`git diff --check` 与 14 个未跟踪文件尾随空白检查通过；门禁前后 58 个 Storefront 源码及主题测试文件 SHA-256 一致。测试/build 日志为 `/tmp/medusa-home-final-tests.log`、`/tmp/medusa-home-final-build.log`。
- **提示与限制：** 测试有非阻断的 Node `MODULE_TYPELESS_PACKAGE_JSON`、实验性 VM Modules 与 Jest forceExit 提示。验证方 `build-check` 技能加载器因执行权限不足未加载，已直接逐项完成门禁，未改权限或配置。未做浏览器、hydration、视觉响应式或真实 Medusa 联调；未启动服务、读取环境文件/凭据或访问真实 provider/业务接口。404/恢复分支、全站 UI-only 替换、多站点、运行时主题切换和生产能力未由此完成，Stripe/payment/order 仍暂缓或未实现。
- **本次文档操作：** 仅更新四份文档并执行 `git diff --check`/status，未重跑上述门禁，未改源码/env/CLAUDE、启动服务、暂存、提交或推送；保留前序阶段历史及其他既有未提交工作。

### Shipping/Returns policy View 历史质量结果（2026-11-28，独立复核报告）

- default theme `ShippingView`、`ReturnsView` 与共享 `PolicyShell` 已抽取，`index.ts` 提供静态入口、`PolicyNotice` 保留兼容入口；路由仍拥有数据获取、policy resolution、最小区域投影、动态渲染、metadata 与既有单一 `StoreLayout`。View 只接收最小展示 props，政策运行时/业务逻辑不迁入主题，原规则与文案不变。
- **该轮通过：** 根 `npm test` 为 Backend **27/27**、Storefront **197/197**；focused policy/theme **67/67**、0 failures。根 lint（另含 scoped policy ESLint）、typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 与隔离占位环境下 Compose 配置校验、隔离占位环境完整根 build、`git diff --check` 和未跟踪文件尾随空白检查均通过。下节 Checkout **217 项**为前序历史结果。
- 复核覆盖安全失败/未发布状态、USD fallback/无效 metadata、格式化、税与零价格区分、可选退货条款、安全转义与严格主题 import 边界；未发现 scoped policy 缺陷，无需源码修正。
- 无浏览器、hydration、视觉、live HTTP/Medusa、服务/provider/凭据或外部 API 验证；不代表首页/404、恢复分支、全站主题化、运行时主题切换或真实 multisite 完成。Stripe/payment/order 与生产/多站点范围仍暂缓或未实现。本次只更新四份文档并执行最终 diff 空白检查/status，不重跑门禁、启动服务、改源码/env/CLAUDE、暂存、提交或推送，保留其他既有工作区改动。

### CheckoutView 直接回归历史结果（2026-11-28，前序 217 项报告）

- 仅扩展 `apps/storefront/tests/theme-boundary.test.mjs`，增加 **13 项**直接 CheckoutView 回归，复用现有 React/VM harness、实际 checkout 投影和 `ProductImage`，保留 catalog/product/cart 断言。覆盖地址字段/回调、配送选项/不可用状态、合计/缺失价格、可访问的 disabled/pending 反馈、不可用支付控件与投影隐私。
- **该轮通过：专项主题 55 项；根 217 项（Backend 27、Storefront 190）**。根 lint/typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 下 Compose 配置校验及隔离环境、占位公开变量下完整根 build 均通过。上节 **204 项**是前序历史结果，不再作为当前计数。
- `CheckoutForm` 保留客户端状态与 mutation、pending/uncertain、乐观配送选择及失败回滚；`CheckoutView` 只负责展示与回调转交。服务端 page 加载/recovery、`ProductImage`/客户端岛、字段 allowlist、metadata 和 API 契约均未改变。
- 这是实际 View 静态渲染和直接 handler/callback 覆盖，不是浏览器、DOM、hydration、图片真实加载或新增 live Medusa E2E。当时 policy View 抽取、真实 multisite、runtime switching 和独立发布仍属未来；Stripe/payment/order 仍暂缓/未实现。
- 测试轮未改源码/env、启动服务、暂存、提交或推送；本次只更新四份文档并执行 `git diff --check`，不重跑门禁，不改 CLAUDE、源码、环境、Git 历史或服务，保留其他既有工作区修改。

### Cart 抽取历史质量结果（2026-11-28，审查报告）

- Cart 抽取审查完成，未发现需要修改 Cart 视图实现的缺陷。Cart 路由仍负责服务端读取与恢复分支；交互控制器继续使用既有 `useCartMutation`，向静态 default theme 的 Cart View 传入客户端回调。
- 新增回归覆盖变更连线、禁用状态与反馈、重置、金额语义、空购物车、路由恢复及主题导入边界；这些覆盖不等于新增浏览器/hydration 或真实 Medusa E2E 验证。
- 根 lint、typecheck、Compose 配置、占位环境完整构建和 `git diff --check` 通过；最新测试共 **203 项（Backend 27，Storefront 176）**。未报告最新专项主题测试数，不推算。
- 测试输出包含 Node 实验性 VM Modules 与 `MODULE_TYPELESS_PACKAGE_JSON` 警告；构建、lint、typecheck 无警告。
- 审查保留其他既有工作区修改，未启动服务、修改运行环境、暂存、提交或推送；本次仅更新四份文档并执行 diff 空白检查，未重跑这些门禁。

### 商品详情拆分历史质量结果（2026-11-28，独立复核报告）

- `npm test --workspace=@b2c/storefront`：通过，**168 项**。
- 根 `npm test`：通过，Backend **4 套件/27 项**，合计 **27 + 168 = 195 项**。
- 专项 `tests/theme-boundary.test.mjs`：**33 项**通过、既有断言保留；实际 React 静态渲染覆盖 catalog/layout/详情与公开输入/import 边界，隔离路由测试确认成功空结果才 404，上游故障显示安全提示而非误报 404。
- lint、typecheck、Compose 配置校验、占位公开配置下完整 Backend/Admin/Storefront production build 均通过；`/store/[handle]` 保持动态服务端渲染。
- 报告中的 `git diff --check`：通过。

**首片历史门禁：** 专项主题测试 14 项、Storefront 149 项、根 **27 + 149 = 176 项**，当时 Storefront lint/typecheck/production build 及未跟踪主题文件空白检查均通过；覆盖价格、链接、ARIA、分页、空目录/超页、nullable 数据、壳层唯一性。更早购物车/结账/SEO 门禁为 **27 + 138 = 165 项**，根 lint/typecheck、Compose 和完整 build 通过。历史数字不替换为本次结果。

本次仅整理四份文档并执行 `git diff --check`，未重跑 tests/lint/typecheck/build、Compose 或运行时验证；上述结果依据实现及独立复核报告。

### 商品详情 Next HTTP/SSR（本地 fixture，非真实 Medusa）

- production Next 使用本地 GET-only 回环 fixture 和占位 key：带图库、无图占位、转义内容详情及列表均 **200**；缺失商品 **404/noindex**；fixture 上游 **503** 转为安全提示 **200/noindex**。
- 检查初始规格、图库顺序与加载优先级、价格库存、canonical/Open Graph、安全转义且可解析的 JSON-LD 与壳层不重复。共 **12 次 fixture GET**，无非 GET 请求。
- 报告确认临时工作区与进程已清理、端口已释放；未使用数据库、真实凭据、支付、邮件或 R2。未运行浏览器，不覆盖 hydration、图片实际加载或交互事件。

### V1 首片 Next HTTP/SSR 与 CSS（历史本地 fixture，非真实 Medusa）

- production Next 连接本地 GET-only 内存 stub；有商品、末页、超页、空目录、安全上游错误及无 cookie 的 `/cart`、`/checkout` 均返回 200，含预期可见内容且只有一个壳层。无会话 Cart/Checkout 不证明其交互流程。
- 响应实际引用的编译 CSS 返回 200，六个 token 定义齐全，无未解析本地 token import；不等于浏览器 computed-style 或视觉已验证。
- 报告确认两个临时进程已停止、端口关闭、临时文件移除，无新运行资源遗留。未使用数据库、Docker、真实 key/provider/用户 `.env`、业务写入或浏览器；本次文档整理未启动服务。

React 静态渲染与 Next HTTP fixture 不是浏览器/hydration、真实 provider 或新的真实 Medusa E2E。下文真实 Medusa、shipping fixture、媒体/购物车验收均为独立历史证据；不将其归入此次主题验证。checkout 点击交互、响应式视觉、Console、图片加载失败/恢复和生产 HTTPS cookie 仍无新增验证。

复核边界：Controller 继续拥有分页、数据获取、安全错误与 SEO；详情路由将成功详情与商品专属嵌套 not-found 展示委托主题，404 判定仍归平台；全局未匹配 URL 另由 `app/not-found.tsx` 的 404 占位基线处理，路由/平台边界拥有该处理，主题只提供中性文案与链接。主题只消费公开可序列化模型，Cart/Checkout View 可接收客户端控制器回调，但不接管 mutation 或安全策略；主题不导入 Medusa SDK、transport、server service 或 route handler。Adapter/API、金额格式化、mutation、安全与 SEO 行为未改变；既有路由动态渲染、缓存、cookie/origin 与 Web Locks 约定保留。当前 CI 仍构建/发布 Backend 和 Storefront 两个镜像；Shipping/Returns View 已完成展示层抽取，但 policy resolution/业务逻辑仍在平台/controller 层。Storefront-only 发布门禁、独立多站点部署、第二站点验收、版本兼容自动化与 runtime theme switching 均属未来工作。本轮没有 Next.js 升级或 package 抽取。

最新 404 测试保留 Node `MODULE_TYPELESS_PACKAGE_JSON` 提示，首页历史测试的其他非阻断提示已在对应节记录。Cart 和前序 Checkout 204 项报告的警告已在相应历史质量结果中记录。以下为较早验证报告的非失败输出，不表示最新构建仍有这些警告：

- Node 原生 TypeScript 测试的 `MODULE_TYPELESS_PACKAGE_JSON` 警告。
- Backend Jest 的实验性 VM 模块和 `--forceExit` 提示。
- 商品详情轮 production build 提示未启用构建缓存。
- Backend build 未配置 Redis 时使用 fake Redis。
- Medusa build 跳过不可用的 link 目录。

生成文件状态：

- `apps/backend/.medusa/`：已生成但被 `.gitignore` 忽略。
- `apps/storefront/.next/`：已生成但被 `.gitignore` 忽略。
- 工作区未产生新的未跟踪构建产物。

相关变更文件：

- `/home/ubuntu/Medusa/apps/storefront/src/themes/default/global-not-found-view.tsx`
- `/home/ubuntu/Medusa/apps/storefront/src/app/not-found.tsx`
- `/home/ubuntu/Medusa/apps/storefront/src/themes/default/product-not-found-view.tsx`
- `/home/ubuntu/Medusa/apps/storefront/src/app/store/[handle]/not-found.tsx`
- `/home/ubuntu/Medusa/apps/storefront/src/themes/default/home-view.tsx`
- `/home/ubuntu/Medusa/apps/storefront/src/app/page.tsx`
- `/home/ubuntu/Medusa/apps/storefront/src/themes/default/index.ts`
- `/home/ubuntu/Medusa/apps/storefront/src/themes/default/layout.tsx`
- `/home/ubuntu/Medusa/apps/storefront/src/themes/default/catalog-view.tsx`
- `/home/ubuntu/Medusa/apps/storefront/src/themes/default/product-detail-view.tsx`
- `/home/ubuntu/Medusa/apps/storefront/src/app/store/[handle]/page.tsx`
- `/home/ubuntu/Medusa/apps/storefront/src/themes/default/public-model-contract.ts`
- `/home/ubuntu/Medusa/apps/storefront/src/themes/default/tokens.css`
- `/home/ubuntu/Medusa/apps/storefront/src/app/store/page.tsx`
- `/home/ubuntu/Medusa/apps/storefront/src/app/store/layout.tsx`
- `/home/ubuntu/Medusa/apps/storefront/tests/theme-boundary.test.mjs`
- `/home/ubuntu/Medusa/apps/storefront/src/themes/default/cart-view.tsx`
- `/home/ubuntu/Medusa/apps/storefront/src/themes/default/checkout-view.tsx`
- `/home/ubuntu/Medusa/apps/storefront/src/components/checkout-form.tsx`
- `/home/ubuntu/Medusa/apps/storefront/src/components/cart-contents.tsx`
- `/home/ubuntu/Medusa/apps/storefront/src/components/cart-feedback.tsx`
- `/home/ubuntu/Medusa/apps/storefront/tests/totals-display.test.mjs`
- `/home/ubuntu/Medusa/apps/storefront/src/themes/default/policy-shell.tsx`
- `/home/ubuntu/Medusa/apps/storefront/src/themes/default/shipping-view.tsx`
- `/home/ubuntu/Medusa/apps/storefront/src/themes/default/returns-view.tsx`
- `/home/ubuntu/Medusa/apps/storefront/src/components/policy-notice.tsx`
- `/home/ubuntu/Medusa/apps/storefront/src/app/shipping/page.tsx`
- `/home/ubuntu/Medusa/apps/storefront/src/app/returns/page.tsx`
- `/home/ubuntu/Medusa/apps/storefront/tests/storefront-ports.test.mjs`

未执行 commit 或 push。

显式边界：第二个站点尚未部署或验收；本次文档更新不改变这一事实。

### 官方 DTC shell 临时适配（2026-11-30，stage 3 已验证）

仅 default theme layout/tokens/CSS presentation 适配官方 DTC starter 的临时视觉方向；platform/controller、路由、真实数据读取、既有链接与 `Payment not configured` 行为保持不变。shell 合约仍包含 skip link、header、命名主导航、`main#main-content.store-shell` 和 footer。未新增国家路由、账号、搜索、collections、依赖或客户端平台逻辑；这是临时 UI baseline，不是最终品牌设计。

focused theme **96/96**、根测试 **233/233**、根 lint、typecheck、隔离 Compose config、占位公开变量下完整 root build 均通过；`git diff --check` 与未跟踪文件尾随空白扫描通过。focus/responsive shell selectors 保留。无浏览器，sticky-header、focus-ring、footer 渲染和整体视觉仍未验证。Stripe/payment/order、最终 UI、browser/visual/live Medusa、production/staging、multisite 继续等待；本轮只更新文档并执行最终检查，未启动服务、改源码/env/CLAUDE、暂存、提交或推送，历史记录保留。

### 首页官方 DTC hero 临时适配（2026-11-30，stage 4 已验证，分支 `ui/official-dtc-local-test`）

- **实现与边界：** default theme `apps/storefront/src/themes/default/home-view.tsx` 的 hero 采用官方 DTC starter 的临时视觉方向：居中 eyebrow `Medusa storefront`、`h1#page-title` `Product browsing`、原 lede 文案，以及新增居中 `.hero-actions`（`/store` 的 `Browse products` 主 `.button` + `/cart` 的 `View cart` `.secondary-link`）。`app/globals.css` 仅做首页作用域调整（`.hero` 从共享 `.hero, .card` 拆出为无卡片居中 hero、新增 `.hero-actions`/`.hero-actions .button`/`.secondary-link`、更宽 `.page-shell` gutter、移动端全宽堆叠）。`HomeView` 保持静态、无 props、仅 `next/link` 导入，保留单一 `main.page-shell`、单一 h1、`aria-labelledby`、现有文案与两个链接；`app/page.tsx` 委托、路由与平台/controller 边界不变。这是临时 UI baseline，**不是最终品牌/UI 设计**。
- **门禁（实际 exit）：** 专项 `theme-boundary.test.mjs` **96/96**、根 `npm test` **Backend 27/27、Storefront 233/233**、根 `npm run lint`、`npm run typecheck`、隔离 Compose config（占位值）、占位公开变量下完整根 build 均 exit 0；`git diff --check` 与 32 个未跟踪文件尾随空白扫描干净。
- **限制与操作：** 无浏览器，hero 间距/字体与无卡片观感未视觉验证；Stripe/payment/order、最终 UI、browser/visual/live Medusa、production/staging 与 multisite/runtime switching 继续等待。本次只更新四份当前文档并执行最终 diff/status/空白检查，未改源码/env/CLAUDE、未启动服务/测试/构建、未暂存/提交/推送，保留既有改动与历史记录。

### 商品目录与详情页官方 DTC 临时适配（2026-11-30，stage 5 已验证）

目录与详情的 default theme presentation 现采用官方 DTC starter 方向的临时布局：`CatalogView` 增加 heading/count、响应式媒体 wrapper、卡片层级、编码详情链接和分页 variants；`ProductDetailView` 增加商品标题 ARIA 标注。共享 CSS 增加 4/3/2/1 列目录断点、卡片比例与 hover/focus、分页、详情双栏/图库比例、移动端堆叠和 reduced-motion；目录标题样式限定于目录作用域。该 UI 仍是临时 placeholder，不是最终品牌设计。

Controller/Adapter、路由、SEO/metadata、Region projection、主单位价格、variants、图片安全 controller 与 fallback 行为保持不变。专项主题 **96/96**、根 **233/233**（Backend 27、Storefront 233）、lint、typecheck、隔离 Compose config、占位公开变量 build、diff 与未跟踪文件空白检查均通过。未做浏览器视觉/响应式或 live product E2E，实际远程图片加载/失败仍未验证；最终品牌 UI、支付/订单、production/staging 与 multisite/runtime switching 继续等待。本次只更新文档，保留历史记录和其他脏工作区改动。

### Playwright 浏览器 smoke 记录（2026-11-30）

- `apps/storefront/e2e/app-smoke.spec.ts` 已加入当前 e2e scope。WSL bundled Chromium `159.0.8154.6` 可用；runtime data-URL smoke 通过 1 项，隔离 production Storefront 的 Playwright app smoke **3/3 passed、0 failed**。
- `/` HTTP 200，`Product browsing` 可见，恰有一个 main/h1、一个 Store 链接和一个 Cart 链接，无 pageerror/console error；未知路径 HTTP 404，`Page not found`、`Browse products`、`Back to home` 可见，恰有一个 main/header/footer，无商品文案或 pageerror。浏览器仅产生预期 document-level 404 resource diagnostic。
- 使用占位公开环境运行独立 production Storefront 于 `127.0.0.1:8000`，随后停止 PID `810349` 并移除临时日志；Storefront typecheck/lint 与最终 diff 检查通过。本轮未重跑测试/build/services。
- 限制：没有真实 Backend/Compose/key/catalog/cart/checkout business E2E，也没有图片、交互、hydration、视觉 diff、多 viewport、支付、订单或 live Medusa 验证。浏览器覆盖仅为隔离 production Storefront 的首页/global404 placeholder，不改变 placeholder/final UI waiting states。

### 真实本地商品/购物车浏览器 E2E（2026-11-30，运行报告）

- **新增 spec：** `apps/storefront/e2e/catalog-cart.spec.ts`（唯一新文件）；既有 `playwright.config.ts` 未改（`baseURL http://localhost:8000`、`trace/video: off`、Chromium）。浏览器为 Playwright bundled Chromium `159.0.8154.6`（`@playwright/test` `1.65.1`）。
- **真实运行时：** PostgreSQL/Redis healthy、`backend-server` healthy（`127.0.0.1:9000` `/health` 200）、`backend-worker` up、Storefront `127.0.0.1:8000`。Storefront 镜像按当前工作区重建（旧容器运行过期代码、缺当前 404 壳层致 `app-smoke` 404 测试失败）；真实 publishable key 经受保护临时文件注入（值未打印）、用后删除；后端未重建、bootstrap 未重跑。
- **结果：** 单 spec **1 passed, 0 failed**（2.6s）；全量 `npx playwright test` **4 passed, 0 failed**（含 `app-smoke` 2 项、`browser-runtime` 1 项）；`tsc --noEmit` 与 targeted `eslint` exit 0。
- **断言：** `/store` 200、`All products` h1、`Test Product` `$10.00`；`/store/test-product` Size `One Size`、`SKU: TEST-001`、`$10.00`、`In stock`，Add to cart → `Item added to your cart.`；`/cart` 数量 1、`Estimated line total: $10.00`、USD 合计 `$10.00`；设 3 → `$30.00`；Remove → `Your cart is empty`、`Browse products`、无 cart-items 列表/合计。隔离 `browser.newContext()` 并在 `finally` 清 cookie；`pageerror`/非资源 `console.error` 断言为空（仅忽略 `Failed to load resource` 诊断）。
- **只读 DB 核对：** `orders=0`、`payment_collection=0`、`payment_session=0`；7 个 cart（本轮 2：`cart_01M8NZ47CD3E6AP1SF48WTH9NV`、`cart_01M8NZ51WYRY5FVF91CCNQZ1RF`；前序 5）均 0 active line items、未删除、需批准。4 行 `notification` 为历史 `manual-resend-test`。日志仅见 catalog/region GET 与 cart POST/GET/DELETE，worker 处理 `cart.*` 0 订阅者；无通知、邮件、R2、支付或订单。
- **服务/留存：** 5 个容器与卷保留、业务数据未删；仅停止本轮宿主机 Next 进程（PIDs 839327/839329）、清理临时文件、将 Compose `storefront` 容器恢复为先前运行状态；未改 `.env`；分支 `ui/official-dtc-local-test` 仍为 `39ace3f`，未 commit/push，`git diff --check` 干净。新产物仅 `test-results/.last-run.json`（passed，无 trace/video/截图）。
- **限制：** 仅本地、仅商品浏览→详情→购物车加购/改量/移除；不含 checkout 完成、支付/Stripe、下单、邮件、R2 商品媒体或 Windows 转发访问。UI 仍是临时功能占位，不是最终品牌视觉，也不代表生产/多站点就绪。


- `ProductImageView` 负责安全输入后的图片/占位展示；`ProductImage` controller 保留 `safeImageUrl` URL policy、`failedSrc`、浏览器 `onError` 转换、兼容入口及加载/referrer 行为契约。只有已验证 URL 到达 View，图片属性、占位可访问性、eager/lazy、`no-referrer` 与失败 fallback 未变。
- `VariantPicker` 仍为独立客户端交互岛；购物车、目录和商品详情行为保持不变。该边界是**中性功能 placeholder/media 展示层，不是最终品牌/UI 设计**；主题导出与 `theme-boundary.test.mjs` 边界断言正确。
- 专项主题/目录测试 **99/99**、根测试 **230/230**（Backend 27）通过；lint、typecheck、隔离 placeholder-only Compose config、隔离公开环境完整 build、`git diff --check` 与未跟踪文件空白检查通过。
- 未做浏览器、图片实际加载、hydration 或视觉验证；本轮未启动服务、provider、真实环境或调用外部 API。本次仅更新文档并执行最终 diff/status/空白检查，不重跑门禁、不改源码/env/CLAUDE、不提交或推送。

### 真实本地 Checkout 地址/配送浏览器 E2E（2026-12-01）

当前源码重建并运行真实本地栈（Backend healthy、Worker、PostgreSQL、Redis、Storefront）。Playwright bundled Chromium `159.0.8154.6` 使用隔离 `browser.newContext()`；`apps/storefront/e2e/checkout.spec.ts` **1 passed, 0 failed**（约 10.6 秒）。验证真实 Test Product（SKU `TEST-001`、USD 10.00、库存 10）加购、地址填写/保存、Standard Shipping USD 5.00、Items subtotal USD 10.00、Estimated total USD 15.00，刷新后配送与金额保持；`Payment unavailable` disabled。page errors 与非资源 console errors 均为 0，未发生 payment/session/order/complete 请求；finally 通过 UI 移除商品并清理 cookies/localStorage/sessionStorage，不生成 trace/video。

完整 Playwright 结果为 **4 passed, 1 failed / 5 tests**。失败为既有 catalog-cart 选择器期待 ARIA `region`、当前主题实际为 `complementary`；金额内容仍正确，不是 Checkout 流程失败。失败发生在移除商品前，可能遗留一个本地匿名测试 cart；未做广泛清理。服务保持运行。该结果不等于 Stripe/payment/order completion，也不覆盖最终视觉、多 viewport、hydration 或完整浏览器 QA；未调用 Stripe、订单完成、邮件或 R2。仅更新文档，未改源码/env/CLAUDE，未 commit/push。


源码 fixture 位于 `apps/backend/src/scripts/shipping-fixture.ts`，bootstrap 位于 `apps/backend/src/scripts/bootstrap-local.ts`，批准的本地业务值保持不变：

- Fulfillment set：`US Warehouse Shipping`，type `shipping`
- Service zone：United States，country `us`
- Shipping profile：`Local Test Product Shipping`
- Shipping option：`Standard Shipping`，label/code `Standard`/`standard`
- 说明：`5-7 day transit`
- 价格：USD `5.00` flat
- 税：not tax inclusive

运行验收已成功完成受控迁移，重建并启动当前 Backend/Worker，并连续运行本地 bootstrap 两次。两次均成功，且确认持久化记录幂等存在：1 个 fulfillment set、1 个 `us` service zone、1 个 `manual_manual` provider 关联、1 个 `Standard Shipping` option 和 1 个本地 profile。

真实 Storefront 验收已通过：一次性 Cart 写入 US 地址后，Store API 返回 1 个 Standard Shipping（USD 5.00、5-7 day transit、非含税）；通过 Checkout 选择后 shipping method 持久化，subtotal 修复后 Storefront 投影 `item_subtotal`，页面以 **Items subtotal (before tax)**、**Shipping**、**Estimated total reported by store** 显示 USD 10.00、USD 5.00、USD 15.00，刷新/复用 cookie 后保持。`cart.subtotal` 是 Medusa 含配送的 subtotal（USD 15.00），不能替代 Items subtotal；非法 option ID 被拒绝且已选配送方式与金额不变。

## 4. Storefront、SEO 与公开政策

已实现并有离线测试/构建及本地 HTTP 观察：

- `/robots.txt`：允许公开目录，禁止 `/cart`、`/checkout`、`/api/`。
- `/sitemap.xml`：动态列出公开路由和当前可见商品；Backend 不可用时保留安全的静态公开路由。
- 商品详情：canonical、JSON-LD、Open Graph 价格/币种/availability 使用投影后的真实目录数据，不生成虚假 offer。
- `/shipping`：公开政策值为 USD 5.00 flat、Standard、5-7 days、tax not inclusive；无效或未发布 metadata 不猜测，显示 not published。
- `/returns`：没有已发布 return metadata 时显示 not published。
- 本地运行报告确认 `/robots.txt`、`/sitemap.xml`、`/shipping`、`/returns`、商品列表和详情返回 HTTP 200，并确认商品 JSON-LD/Open Graph 价格元数据。

以上路由未完成浏览器逐项视觉、hydration 和 Console 验证。

## 5. Checkout 与明确边界

Checkout 已实现 HttpOnly cart cookie、邮箱/地址收集更新、真实 shipping option 查询、服务端归属校验、shipping method 写入、动态 payment provider 列表、payment collection/session、complete cart、订单确认页及安全错误/幂等重试。`CheckoutForm` 是客户端交互 controller，default theme `CheckoutView` 是 presentational UI；服务端 `/checkout` 与 `/api/checkout/orders` 仍负责状态加载、cookie 交付、支付/订单写入与 recovery。

明确未实现且本轮不扩大范围：

- Stripe/Elements 或在线卡支付确认、支付 webhook
- 客户账户、订单历史和搜索
- Admin HTTP multipart 图片上传验证
- 最终品牌视觉设计

Manual Payment 本地闭环已通过真实 Playwright、Admin capture/fulfillment、库存和 Resend 测试收件箱验证；Manual 不实际在线扣款，不能据此宣称 Stripe 或正式线上收款已就绪。

## 6. 前序真实 Medusa 验收的基础设施留存（历史）

前序真实 Medusa 验收结束后，仅停止该轮启动的服务；PostgreSQL/Redis 数据卷、既有容器与网络按项目约束保留，未执行 `down -v`、`rm`、`prune` 或卷删除。该轮临时 cart 已按精确目标软删除（逻辑删除，非物理清除），受保护 key/恢复材料不在本文输出。前序主题首片验证仅使用临时 Next 与 GET-only 内存 stub，两进程及临时文件已按报告清理，没有新增上述数据库或 Docker 操作；本轮 policy 验证未启动服务，本次文档整理也未启动服务。

后续重点转为：结账浏览器交互验收、Admin multipart 上传验证、订单/支付方案决策及 staging/production 基础设施；支付、Stripe、订单完成和浏览器 E2E 仍未完成。

### Cart 官方 DTC 临时视觉适配（2026-12-01，已验证）

Cart 的 default theme presentation 已采用官方 DTC starter 方向的临时布局：媒体框、行层级、价格/数量/移除控件、summary/sidebar、空购物车 CTA、feedback/reset 展示、移动端堆叠和 reduced-motion。Cart controller、cookie/Origin 校验、Web Locks、mutation callbacks、pending/uncertain 门控与恢复、`ProductImage`/`ResetCart`/`CartFeedback` 边界和金额语义均保持不变；未改变 API、支付、订单或业务规则。Focused Cart/theme/amount tests **106/106**，根测试 **233/233**，lint、typecheck、隔离 Compose config、占位环境完整 build、diff/whitespace checks 均通过。未做浏览器视觉、hydration、responsive interaction 或 live Cart E2E；这是临时 UI baseline，不是最终品牌设计。Stripe/payment/order、最终 UI、production/staging 与 multisite 仍等待后续阶段。本次仅更新文档，未启动服务、改源码/env/CLAUDE、提交或推送，历史记录保留。

### Checkout 官方 DTC 临时视觉适配（2026-12-01，已验证）

`apps/storefront/src/themes/default/checkout-view.tsx` 与 `app/globals.css` 增加官方 DTC starter 方向的临时 Checkout presentation：响应式双栏与移动堆叠、地址/配送/支付/订单摘要卡片、字段尺寸、focus/disabled 状态、shipping radio、商品行、totals hierarchy、sticky summary 和 reduced-motion 友好样式；`tests/theme-boundary.test.mjs` 增加 intentional checkout selector/markup assertions。未宣称最终品牌视觉。

`CheckoutForm`/controller、地址 allowlist 与 autocomplete/长度约束、shipping ownership 与失败 rollback、pending/uncertain disabled states、major-unit amounts/tax labels、安全 private projection、single shell、dynamic/noindex metadata、Payment unavailable/waiting 及 no payment/order creation 均保持不变。没有 service、API、Backend 或环境改动。

Focused checkout/theme/totals tests **106 passed, 0 failed**；完整测试 **233 Storefront + 27 Backend**，lint、typecheck、隔离 Compose config、占位配置完整 build、`git diff --check` 与未跟踪文件 whitespace scan 均通过。浏览器/视觉、hydration、responsive interaction、live Checkout E2E 仍待后续；Payment unavailable/waiting 不会创建订单，Stripe/payment/order 未实现。本轮仅更新文档，未启动服务、浏览器或 live call，未改 source/env/CLAUDE、未 commit/push。


### 真实本地 Checkout/Playwright 复跑记录（2026-12-01）

完整 Chromium Playwright 套件共 **5 tests，5 passed，0 failed**：`browser-runtime.spec.ts` 1、`app-smoke.spec.ts` 2、`catalog-cart.spec.ts` 1、`checkout.spec.ts` 1。`catalog-cart.spec.ts` 使用当前可访问的 `complementary` Cart summary landmark（不再使用过时的 `region` selector），teardown 前 best-effort 移除 cart line，并清理 cookies、localStorage、sessionStorage。诊断断言中的 page errors 与非资源 console errors 均为 0；Storefront typecheck、lint 与 `git diff --check` 通过。此前失败运行可能遗留的 disposable 匿名 cart 无法识别，未按 ID 删除，未做广泛数据库清理。未启动或停止服务，未读取或打印 key。Checkout E2E、支付/订单完成、Stripe、最终 UI、production/staging 与 multisite 仍按既有边界分别处理。

### Shipping/Returns 官方 DTC 临时视觉适配（2026-12-01，已验证）

`ShippingView`、`ReturnsView` 与共享 `PolicyShell` 完成官方 DTC starter 方向的临时 policy presentation 适配：heading hierarchy、`aria-labelledby`、Region metadata、语义化 policy card rows、响应式堆叠、focus-safe back link 与 policy spacing。仅改变主题展示；policy resolver、Region/error branches、动态渲染、metadata、`getStore`、`StoreLayout` 及路由/controller 边界保持不变。USD fallback 仍精确为 `$5.00`、standard service、`5-7 days`、taxes not included；returns optional fields、unpublished states、safe escaping 与业务规则未改变。

专项 theme tests **96 passed, 0 failed**；根测试 **Backend 27、Storefront 233**，lint、typecheck、隔离 Compose config、占位配置完整 build、`git diff --check` 与未跟踪文件 whitespace scan 均通过。未做 policy browser E2E、视觉/hydration 或 live HTTP/Medusa 验证；最终 UI、Stripe/payment/order、production/staging 与 multisite/runtime theme switching 继续等待。本次仅更新文档，未改源码/env/CLAUDE、未启动服务、未 commit/push。
