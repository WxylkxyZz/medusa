# Storefront 可复用建站基座架构

> 状态：V1 边界已在当前单站点 Storefront 实现；多站点部署、运行时主题切换和生产能力仍是目标架构。
>
> 记录日期：2026-11-28；Manual Payment 订单闭环更新：2026-12-21

## V1 当前实现状态

本轮建立了单一 `default` presentation boundary：`src/themes/default/` 提供静态主题 descriptor、站点壳层、`HomeView`、`CatalogView`、`ProductDetailView`、`ProductNotFoundView`、`GlobalNotFoundView`、`CatalogNoticeView`、`CartLoadingView`、`CheckoutLoadingView`、Cart 视觉 View、Cart/Checkout unavailable 与 issue View、`CheckoutView`、`CheckoutNoActiveCartView`、`CheckoutEmptyCartView`、`OrderConfirmationView`、`OrderConfirmationUnavailableView`、`ShippingView`、`ReturnsView`、共享 `PolicyShell`、tokens.css 和 V1 public-model contract。准确范围是静态首页、shell、`/store` 目录、`/store/[handle]` 成功详情及商品嵌套 not-found、全局未匹配 URL 的 404 占位基线、Cart、Checkout、订单确认与 Shipping/Returns 展示；不是全站页面迁移，也不是可切换主题系统。`app/store/page.tsx` 仍负责分页、Store API 调用、安全错误和页面级 View Model 组装；详情路由仍拥有动态渲染、数据获取、错误提示、404、metadata、canonical URL 和 JSON-LD。`app/cart/page.tsx` 仍负责服务端读取和恢复分支，`CartContents` / `useCartMutation` 继续作为客户端交互控制器。Checkout 中 `CheckoutForm` 保持 client interaction controller，负责邮箱/地址/配送/支付选择状态、mutation、提交订单与失败重试；`CheckoutView` 只接收公开状态/回调并负责 presentational UI；服务端 `/checkout` 与 `/api/checkout/orders` controller 继续加载状态、执行 payment collection/session/complete 和 recovery 分支；无活动购物车与空购物车的视觉内容委托 `CheckoutNoActiveCartView` / `CheckoutEmptyCartView`，unavailable 与 saved-cart issue markup 也委托主题 Views。安全错误映射与 issue 判定仍由路由/controller 拥有；Cart `ResetCart` 客户端 mutation 由 controller 作为 ReactNode slot 提供，其警告文案、按钮与反馈展示委托 default theme `ResetCartView`（mutation、Web Locks、pending/uncertain 门控与 router refresh 仍归 controller）。路由保留服务读取、分支优先级/顺序、retry/link 语义、metadata、dynamic 与 `StoreLayout`。现有 Adapter、checkout payment/order mutation、SEO 行为和公开模型契约以平台层为权威。

当前 Adapter / public View Model 路径为 `src/lib/medusa-http.ts`（HTTP transport）、`src/lib/store-api.ts`（Region 与目录 API/投影）、`src/lib/store.ts`（server-only 运行时配置与入口）、`src/lib/catalog.ts`（目录公开模型），以及 `src/lib/cart-*`、`src/lib/checkout-*`、`src/lib/policies.ts` 对应的业务模型。`src/themes/default/public-model-contract.ts` 只做 type-only 的公开模型边界标记，不复制 Medusa DTO，也不是发送给 Backend 的运行时协议。

平台层继续拥有数据获取、Region/Sales Channel/key 解析、分页、错误/安全策略、cookie/origin、Web Locks、mutation、SEO 和金额语义；主题允许拥有布局、文案、可访问的视觉结构、组件组合、品牌 token，以及接收白名单、可序列化 View Model 后的展示逻辑；Cart 客户端 View 还可接收交互控制器传入的客户端回调，但不接管 mutation 与安全策略。主题不得获取密钥或 cart 身份，不得直接调用 SDK/transport/server service，不得实现 route handler 或改变平台安全和业务规则。

当前只证明了静态首页 HomeView + shell + catalog + product detail + 商品嵌套 ProductNotFoundView + CatalogNotice 安全提示展示 View + Cart visual View + Checkout + Shipping/Returns presentation View + tokens + 严格 type-only public contract 这一个静态默认边界；contract 中无用的 runtime marker 已移除。`ProductImage` 仍为兼容客户端岛，`VariantPicker` 客户端交互岛路径与实现保持不变；Cart 的服务端恢复与客户端交互控制、Checkout 的服务端状态/恢复与 `CheckoutForm` mutation controller 并未主题化。`/shipping`、`/returns` 路由仍负责数据获取、policy resolution、动态渲染、metadata 与既有单一 `StoreLayout`；主题 `ShippingView`、`ReturnsView`、共享 `PolicyShell` 仅接收最小展示 props，区域只投影所需公开字段，`PolicyNotice` 保留兼容入口。政策运行时/业务逻辑不迁入主题，规则和文案不变。根路由同步委托无 props 的 `HomeView`；首页保留独立 `main.page-shell`，不使用 `DefaultThemeLayout` 或 `StoreLayout`，根布局、metadata 与既有 CSS 未改动。商品嵌套 not-found 只完成展示抽取，404 判定仍由平台拥有；全局未匹配 URL 另有 `app/not-found.tsx` 占位基线，在单个 `DefaultThemeLayout` 壳层内渲染 `GlobalNotFoundView`，属占位/基线而非最终品牌设计；恢复分支、主题交换、多站点运行时、独立部署或最终视觉设计并未由此完成。

### Playwright 浏览器 smoke 验证（2026-11-30）

`apps/storefront/e2e/app-smoke.spec.ts` 已纳入当前 e2e scope。WSL bundled Chromium `159.0.8154.6` 可用，runtime data-URL smoke 通过 1 项；隔离 production Storefront 的 Playwright app smoke **3/3 passed，0 failed**：`/` HTTP 200 且 `Product browsing`、单一 main/h1、Store/Cart 链接和无 browser error 均符合预期；未知路径 HTTP 404 且全局 404 placeholder 文案、单一 main/header/footer 和无商品文案符合预期，仅有预期 document-level 404 resource diagnostic。独立 production server 使用占位公开环境运行于 `127.0.0.1:8000`，已停止 PID `810349` 并移除临时日志；Storefront typecheck/lint 与最终 diff 检查通过。

该证据仅证明首页和全局 404 placeholder 的浏览器级壳层，不证明真实 Backend/Compose/key/catalog/cart/checkout、图片、交互、hydration、视觉、多 viewport、支付、订单或 live Medusa。当前仍是中性 placeholder/final UI waiting state，非最终品牌设计或全站 E2E。

### 真实本地商品/购物车浏览器 E2E（2026-11-30，运行报告）

新增 `apps/storefront/e2e/catalog-cart.spec.ts`，对**真实本地 Medusa 栈**运行 Playwright Chromium `159.0.8154.6`（`@playwright/test` `1.65.1`，既有 `playwright.config.ts` 未改）。单 spec `npm run test:e2e --workspace=@b2c/storefront -- e2e/catalog-cart.spec.ts` **1 passed, 0 failed**（2.6s），全量 **4 passed, 0 failed**。断言 `/store` 200、`All products` h1、`Test Product` `$10.00`；`/store/test-product` Size `One Size`、`SKU: TEST-001`、`$10.00`、`In stock`，Add to cart → `Item added to your cart.`；`/cart` 数量 1、行 `$10.00`、USD 合计 `$10.00`；改 3 → `$30.00`；Remove → `Your cart is empty`、`Browse products`、无合计。隔离 `browser.newContext()` 并在 `finally` 清 cookie；`pageerror`/非资源 `console.error` 断言为空。只读 psql：`orders`/`payment_collection`/`payment_session` 均为 0；7 个 cart（本轮 2 + 前序 5）均 0 active line items、未删除、需批准；无通知/邮件/R2/支付/订单活动。服务、卷与业务数据保留，分支 `ui/official-dtc-local-test` 未提交，`git diff --check` 干净。该证据仅覆盖**本地商品浏览→详情→购物车加购/改量/移除**；不覆盖 checkout 完成、支付/Stripe、下单、邮件、R2 商品媒体；UI 仍为临时功能占位，非最终品牌视觉，也不代表生产/多站点就绪。


`VariantPickerView` 负责商品选项/变体/购买状态、加入购物车、反馈、View cart、支付说明和 noscript 的展示；这是中性功能 placeholder UI，不是最终品牌/UI 设计。`VariantPicker` controller 保留 selection state、初始化/匹配、可用性与购买规则、显式变体选择、add mutation payload、pending/uncertain 门控、selection reset、回调 wiring 与 client island；ProductDetailView 集成和 public props 不变。View 无 mutation、router、fetch、环境或平台服务导入。

专项主题 **95/95**、根测试 **232/232**（Backend 27）通过；lint、typecheck、placeholder-only production build、隔离 Compose 配置、diff 与未跟踪文件空白检查通过。未做浏览器、hydration、交互事件、视觉或 live Medusa 验证；本次仅更新文档并做最终检查，不重跑门禁、不改源码/env/CLAUDE、不启动服务、不暂存、提交或推送。

### V1 首片最终验证（2026-11-28）

以下来自最终测试与运行报告，不是本次文档整理重新执行的结果：

- `tests/theme-boundary.test.mjs`：14 个通过，覆盖实际 `CatalogView`、layout、`ProductImage` 的 React 静态渲染、价格、链接、ARIA、分页、空目录/超页、nullable 数据、壳层唯一性与 import 边界。
- Storefront tests、lint、typecheck 和 production build 均通过；根 `npm test` 为 **27 Backend + 149 Storefront = 176**。
- production Next HTTP/SSR 使用本地 GET-only 内存 stub：有商品、末页、超页、空目录、安全上游错误及无 cookie 的 `/cart`、`/checkout` 均返回 200，含预期可见内容且只有一个壳层。响应引用的编译 CSS 返回 200，六个 token 定义齐全，无未解析的本地 token import。
- Adapter/API/controller、金额格式化、mutation、安全及 SEO 代码未改变；不是全站主题化证明。React 静态渲染与 Next HTTP fixture 不覆盖浏览器事件、hydration、视觉或 Console，也不是新的真实 Medusa E2E；既有真实 Medusa 验收仍是独立历史证据。
- 报告确认两个临时进程已停止、端口关闭、临时文件已移除；未使用数据库、Docker、真实 key/provider/用户 `.env`、业务写入或浏览器。无新运行资源遗留，本次文档整理未启动服务。
- `git diff --check` 与未跟踪主题文件空白检查通过；theme 工作仍为 `main` / `39ace3f` 上的未提交改动，未 commit/push。

### 商品详情展示层拆分验证（2026-11-28）

以下来自本次实现与独立复核报告；上节 14/149 项是首片历史证据，不替换为本次数字：

- 该轮专项 `theme-boundary.test.mjs` **33 项**通过、既有断言保留；Storefront **168 项**、Backend **4 套件/27 项**通过，根测试共 **195 项**。覆盖实际 React 静态渲染、详情公开输入/import 边界及隔离路由控制；成功空结果才 404，上游故障显示安全提示而非误报 404。
- lint、typecheck、Compose 配置校验、占位公开配置完整 Backend/Admin/Storefront production build 均通过；`/store/[handle]` 保持动态服务端渲染。构建未启用缓存，测试有实验 VM Modules 与 module-type 非失败警告。
- production Next 使用仅支持 GET 的本地回环 fixture 与占位 key：带图库、无图占位及转义内容详情为 **200**，缺失商品为 **404/noindex**，fixture 上游 **503** 转为安全提示 **200/noindex**，列表为 **200**。验证初始规格、图库顺序/加载优先级、价格库存、canonical/Open Graph、安全转义且可解析的 JSON-LD 与单一壳层；共 **12 次 fixture GET**，无非 GET 请求。
- 主题无后端、环境变量或 SDK 运行时依赖；`ProductImage`、`VariantPicker`、公开模型契约及依赖未改动。路由抽取不改变 SEO、错误、安全或业务行为。
- React 静态渲染和 Next HTTP/SSR fixture 不是真实 Medusa/browser/E2E；未验证 hydration、图片实际加载或交互事件。未使用数据库、真实凭据、支付、邮件或 R2，报告确认临时工作区/进程清理完成、端口释放，`git diff --check` 通过。
- 当前文档步骤只更新四份文档并执行 diff 空白检查，不重跑上述验证；全部 theme 增量仍为 `main` / `39ace3f` 上的未提交改动，未暂存、提交、推送或新发布。

### Cart 展示层抽取审查（2026-11-28）

- **审查结论：** Cart 抽取审查完成，未发现需要修改 Cart 视图实现的缺陷。`src/themes/default/cart-view.tsx` 只承担静态 default theme 的 Cart 视觉展示；`app/cart/page.tsx` 仍拥有服务端读取和恢复分支，`CartContents` 使用既有 `useCartMutation` 并把客户端回调传给主题。公开数据模型与客户端回调不是跨服务端/客户端传递购物车身份的通道；cookie/Origin、Web Locks、mutation 和金额语义仍属于平台/客户端交互代码。`ProductImage` 保持兼容客户端岛身份。
- **回归与门禁：** 新增覆盖变更连线、禁用状态与反馈、重置、金额语义、空购物车、路由恢复和主题导入边界。根 lint、typecheck、Compose 配置、占位环境完整构建、`git diff --check` 通过；最新测试共 **203 项（Backend 27，Storefront 176）**。测试输出含 Node 实验性 VM Modules 和 `MODULE_TYPELESS_PACKAGE_JSON` 警告，构建、lint、typecheck 无警告；未提供最新专项主题测试数，不推算。
- **涉及文件：** `src/themes/default/cart-view.tsx`、`src/components/cart-contents.tsx`、`src/components/cart-feedback.tsx`、`tests/theme-boundary.test.mjs`、`tests/totals-display.test.mjs`（均相对 `apps/storefront/`）。
- **证据边界：** 以上为报告结果，本次文档步骤不重跑门禁，仅执行 diff 空白检查。Cart 审查未启动服务、修改运行环境、暂存、提交或推送，并保留其他既有工作区修改。没有新增浏览器/hydration、视觉或真实 Medusa E2E 证明；既有首片/详情/真实联调证据不改写。Checkout 展示迁移在后续章节另有验证记录；当时 policy 展示迁移、多站点部署及主题交换仍未证明，支付、Stripe、订单和 staging/production 缺口不变。

### Checkout 展示层抽取历史验证（2026-11-28，前序 204 项报告）

- **职责拆分：** `src/components/checkout-form.tsx` 的 `CheckoutForm` 保持 client interaction controller，仍管理地址/配送状态与 mutations，并保留乐观配送选项选择及 mutation 失败回滚；`src/themes/default/checkout-view.tsx` 的 `CheckoutView` 只负责 presentational UI。服务端 `app/checkout/page.tsx` 继续加载 checkout state 并处理 recovery 分支。
- **回归验证：** `tests/totals-display.test.mjs` 移除重复 mock，改为渲染实际 `CheckoutView`；`tests/theme-boundary.test.mjs` 覆盖真实 Checkout controller/View boundary 与交互。根测试 **204 项（Backend 27、Storefront 177）**通过；lint、typecheck、Compose 配置、占位 production build 和 `git diff --check` 通过。既有 Node module-type、构建 fake Redis、Jest force-exit 提示保留为警告。
- **验证边界：** 未用真实浏览器，不声称浏览器 E2E、hydration、视觉或真实 Medusa E2E 验证。Stripe/payment collection/session、订单提交、cart complete 与最终购买均仍未实现。
- **本轮文档步骤：** 仅记录验证结果；不重跑门禁、不启动服务、不修改源码/env、不 commit/push。当时主题范围含 shell/catalog/product detail/cart/checkout；policy Views 和真实 multisite 仍未实现/验证。

### CheckoutView 直接回归历史记录（2026-11-28，前序 217 项报告）

- **实际覆盖：** 仅扩展 `tests/theme-boundary.test.mjs`，新增 **13 项**直接 CheckoutView 回归；复用现有 React/VM harness、实际 checkout projections 和 `ProductImage`，保留 catalog/product/cart 断言。覆盖地址字段与回调、配送选项与不可用状态、合计与缺失价格、可访问的 disabled/pending 反馈、不可用支付控件和投影隐私。
- **通过门禁：** 专项主题测试 **55 项**，根测试 **217 项（Backend 27、Storefront 190）**；根 lint/typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 下 Compose 配置校验及隔离环境、占位公开变量下完整根 build 均通过。前序 **204 项**保持为上节历史结果。
- **职责与不变量：** `CheckoutForm` 保留客户端状态、mutation、pending/uncertain 反馈、乐观配送选项选择与失败回滚；`CheckoutView` 只负责展示及回调转交，服务端 page 状态加载/recovery 不变。`ProductImage`/客户端岛、字段 allowlist、metadata 与 API 契约不变；不把回调 props 当作业务身份或后端访问通道。
- **证据与操作边界：** 实际 View 静态渲染与直接 handler/callback 测试，不是浏览器、DOM、hydration、真实图片加载或新增 live Medusa E2E。测试轮未改源码/env、启动服务、暂存、提交或推送；本次只编辑四份文档并执行 `git diff --check`，不重跑门禁或修改 CLAUDE/源码/env/Git 历史/服务。当时 policy View 抽取、多站点、运行时主题切换及独立发布仍是未来工作；Stripe/payment/order 仍暂缓/未实现。

### Shipping/Returns policy View 抽取验证（2026-11-28，独立复核报告）

- **展示职责：** default theme `ShippingView`、`ReturnsView`、共享 `PolicyShell` 与静态 `index.ts` 入口已就位，`PolicyNotice` 保留兼容入口。路由保留数据/policy resolution、最小区域投影、动态渲染、metadata 与既有单一 `StoreLayout`；View 仅接收最小展示 props，不引入完整 Region/metadata、运行时配置或后端依赖。政策业务规则和原文案不变。
- **复核与门禁：** 覆盖安全失败/未发布、USD fallback/无效 metadata、格式化、税与零价格区分、可选退货条款、安全转义、单一壳层及严格主题 import 边界。根测试 Backend **27/27**、Storefront **197/197**，focused policy/theme **67/67**、0 failures；根 lint（另含 scoped policy ESLint）、typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 与隔离占位环境下 Compose 校验、隔离占位环境完整根 build、`git diff --check` 与未跟踪文件尾随空白检查均通过。前序 Checkout **217 项**仍保留为历史结果；独立复核未发现 scoped policy 缺陷，无需源码修正。
- **限制：** 无新增浏览器、hydration、视觉、live HTTP/Medusa、服务/provider/凭据或外部 API 验证；首页/404、恢复分支与全站 UI-only 替换未被证明，真实 multisite、运行时主题切换、独立发布及生产能力未完成，Stripe/payment/order 仍暂缓/未实现。本次文档步骤仅更新四份文档并做最终 diff 空白检查/status，不重跑门禁或启动服务，不改源码/env/CLAUDE 或暂存、提交、推送；保留其他既有改动。

### 首页展示层拆分验证（2026-11-28，独立复核报告）

- **展示职责：** 原首页 JSX 原样迁移至 `src/themes/default/home-view.tsx`，除函数名外源码一致；静态入口导出 `HomeView`，根 `app/page.tsx` 同步、无参数地返回 `<HomeView />`。`HomeView` 无 props，唯一显式运行时依赖为 `next/link`；保留独立 `main.page-shell`、单一 main/h1、文案、ID/classes、链接和 `aria-labelledby`。不使用 `DefaultThemeLayout` 或 `StoreLayout`，不嵌套 main；根布局、metadata、既有 CSS 和其他路由/controller/platform 边界不变。
- **复核与门禁：** 实际 React 静态渲染、空 props 路由委托、同步无参数声明及源码/编译后依赖断言通过，独立复核无需修复。根测试 Backend **4 套件/27 项**、Storefront **200 项**通过，0 失败/取消/跳过；主题边界 **63 项**（新增首页 3 项、既有 60 项）为 Storefront 子集，不重复累加。根 lint/typecheck、`env -i`/独立 HOME/`COMPOSE_DISABLE_ENV_FILE=1`/纯占位配置下 Compose 校验、隔离 PATH/HOME 和公开占位变量下完整 Backend/Admin/Storefront 根 build、`git diff --check` 与 14 个未跟踪文件尾随空白检查均通过，首页保持静态生成。前序 policy/Checkout 数字仍为历史结果。
- **限制与操作：** 证据限于源码等价性、离线测试和构建，不覆盖浏览器、hydration、视觉响应式或真实 Medusa 联调；未启动服务、读取环境文件/凭据或访问真实 provider/业务接口。404/恢复分支、全站 UI-only 替换、multisite、运行时主题切换及生产能力仍未完成，Stripe/payment/order 仍暂缓或未实现。本次仅更新四份文档并执行 diff 空白检查/status，未重跑门禁、改源码/env/CLAUDE、暂存、提交或推送，保留其他既有改动。

### 商品专属 404 展示层拆分验证（2026-11-28，独立复核报告）

- **展示职责：** default theme 新增同步、无 props 的 `ProductNotFoundView`（`src/themes/default/product-not-found-view.tsx`），静态入口导出；`app/store/[handle]/not-found.tsx` 只同步委托 View。原 `section.notice`、文案、class 与 `/store` 链接完全保留，View 不含 shell/main，实际 `/store` layout 继续提供唯一外壳。没有新增全局 `app/not-found.tsx`，未匹配 URL 保持 Next fallback；不把商品专属 View 说成全站 404 主题化。
- **平台不变量：** 仍仅在已发布商品查询成功且为空后，在上游 catch 外调用一次 `notFound()`；上游错误继续显示安全 `CatalogNotice`，metadata 行为不变。商品 `page.tsx` 未因本次抽取修改，其已有工作区改动不属于此增量。
- **复核与门禁：** 实际导出、同步无 props 委托、精确静态 HTML/链接、继承真实 `StoreLayout` 后单一壳层及既有空查询/错误/metadata 测试通过。主题专项 **66/66**，根 Backend **27/27**、Storefront **203/203**，0 失败/跳过；66 项是 Storefront 203 项子集，不重复累加。根 lint/typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 与 `env -i` 隔离环境 Compose 配置校验、`env -i` 和公开占位完整根 build、diff 与未跟踪文件尾随空白检查通过。Node `MODULE_TYPELESS_PACKAGE_JSON` 警告保留，未改 package.json。
- **限制与操作：** 静态测试/构建不证明真实 HTTP 404 状态、初始 Next 错误壳呈现、hydration 或浏览器视觉。前序真实 Medusa 中“文案/链接在 hydration payload、初始 HTML 为错误壳”的历史记录见本地开发文档，本次未复验或消除该限制。恢复分支、全站 UI-only、多站点、运行时主题切换、独立部署、支付/订单与生产限制不变。本次只记录实现/复核报告，更新四份文档并执行 diff/status 与未跟踪文件尾随空白检查，不重跑门禁/服务，不改源码/env/CLAUDE，不暂存、提交或推送，保留既有改动。

### 全局 404 占位基线验证（2026-11-28，独立复核报告）

- **展示与边界：** 新增 `apps/storefront/src/app/not-found.tsx`，只组合 `DefaultThemeLayout` + `GlobalNotFoundView`；`src/themes/default/global-not-found-view.tsx` 由默认主题入口导出。View 是静态 `section.notice`，含 "Page not found" 标题、说明文案和两个链接（`/store` 为 `.button`，`/` 为 "Back to home"），不访问平台层、运行环境、metadata、`notFound()` 或 `next/navigation`。
- **职责划分：** 路由/平台边界继续拥有 404 处理；商品专属嵌套 not-found（`app/store/[handle]/not-found.tsx` → `ProductNotFoundView`，继承 `/store` layout 的唯一外壳）仍是独立的一条边界，与全局 404 不合并。主题只拥有中性文案与链接，全局 404 是**占位/基线**功能实现，不是最终品牌或 UI 设计。
- **复核与门禁：** 根 `npm test` 为 Backend **4 套件/27 项**、Storefront **220 项**（主题专项 **83 项**，是 Storefront 子集，不重复累加），0 失败/取消/跳过。根 lint/typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 与 `env -i` 纯占位 Compose `config --quiet`、`env -i` 显式 PATH/HOME 与公开占位完整根 build 均 exit 0，构建路由表包含 `○ /_not-found`。`git diff --check` 与全部未跟踪文件尾随空白检查通过。非阻断提示：Node `MODULE_TYPELESS_PACKAGE_JSON`、Backend 实验性 VM Modules 与 Jest forceExit、构建 fake Redis。
- **限制与操作：** 未做浏览器、真实 HTTP 404 状态、hydration、视觉或 live Medusa 验证；历史“初始 HTML 为 Next 错误壳、自定义文案只存在于 hydration payload”的观察未重新验证，限制依旧。商品专属 404 章节中“未新增全局 `app/not-found.tsx`”保留为该阶段历史事实。本次仅更新四份文档并执行 diff/status 与未跟踪文件空白检查，不重跑门禁/服务，不改源码/env/CLAUDE，不暂存、提交或推送，保留其他既有改动。

### Cart/Checkout loading 展示层拆分验证（2026-11-28，本次复核）

- **展示职责：** 仅抽取既有 `app/cart/loading.tsx`、`app/checkout/loading.tsx`：边界同步、无参数委托默认主题入口导出的 `CartLoadingView` / `CheckoutLoadingView`。原 JSX、精确文案/Unicode 省略号、独立 `main.store-shell[aria-busy="true"]`、单一 h1 与 `p[role=status]` 不变。View 无 props、无显式运行时导入；不添加共享布局、客户端依赖、全局 loading、额外边界或 skeleton。平台/交互 controller 和 mutation pending 反馈保持原样。
- **实际门禁：** 专项主题 **70/70**（新增 4 项，Storefront 子集），根 Backend **4 套件/27 项**、Storefront **207/207**，共 **234 项**，0 失败/取消/跳过。根 lint/typecheck、`env -i`/独立 HOME/`COMPOSE_DISABLE_ENV_FILE=1`/纯占位 Compose 配置校验、隔离 PATH/HOME 和公开占位完整 Backend/Admin/Storefront 根 build（不可达 Backend `http://127.0.0.1:9`）均 exit 0。diff 与 17 个未跟踪源码/测试文件尾随空白检查通过；Node module-type/实验 VM Modules、Jest forceExit、构建 fake Redis、遥测说明、npm 更新通知为非阻断提示。`build-check` 加载器权限不足，直接完成门禁而未改权限。
- **限制与操作：** 是否显示 loading 取决于 suspension/navigation，不保证每次请求可见；没有浏览器、Suspense streaming、hydration、视觉或真实 Medusa 验证，不代表全站 UI-only 或新增业务能力。未读取真实 env/凭据、启动服务、调用 live API/provider、改 CSS/controller/依赖/env/CLAUDE、暂存、提交或推送。复核无需修复源码，仅更新四份文档并保留其他既有改动；前序验证次数和结论仍为历史记录。

### Cart/Checkout 恢复展示层抽取验证（2026-11-28，独立复核报告）

- **范围与职责：** Cart/Checkout service-unavailable 与 saved-cart issue markup 已委托 default theme views；安全错误映射及 issue 决策仍归 controller。Cart `ResetCart` client mutation 仍由 controller 提供为 ReactNode slot。retry/link 语义、branch ordering、metadata、dynamic、单一 `StoreLayout` 不变；Checkout no-cart/empty/normal presentation 已抽取，Cart normal ready View 保持不变。
- **实际验证：** focused `theme-boundary.test.mjs`、`cart-boundary.test.mjs`、`checkout-boundary.test.mjs` **88/88** 通过，是 Storefront **216/216** 子集，不重复累加；Backend **4 suites/27 tests**、Storefront **216 tests** 通过。Root lint、typecheck、隔离占位 Compose config、占位公开变量完整根 build、`git diff --check` 与 untracked whitespace checks 全通过。
- **限制：** 无浏览器、hydration、视觉或 live Medusa 验证。Node `MODULE_TYPELESS_PACKAGE_JSON` 与 Backend experimental VM modules 警告、build fake Redis 提示保留。

### Checkout 无活动/空购物车展示拆分验证（2026-11-28，独立复核报告）

- **展示/控制边界：** default theme 入口新增导出同步、无参数、只依赖 `next/link` 的 `CheckoutNoActiveCartView` / `CheckoutEmptyCartView`，仅承接 `/checkout` 无活动购物车与空购物车两处视觉分支。原文案、标签、classes、`/store` 与 `/cart` 链接及单一 `StoreLayout` 不变；路由仍拥有服务获取/读取及异常捕获 → saved-cart issue → null cart → empty lines → ready `CheckoutForm` 的优先级、issue/error 恢复、metadata 与 dynamic。unavailable 与 saved-cart issue markup 委托主题 Views，错误映射及 issue 决策仍由 controller 负责；Cart `ResetCart` mutation 作为 ReactNode slot 由 controller 提供。retry/link 语义、分支次序和单一 `StoreLayout` 不变，ready 表单与 Cart normal ready View 保持不变。
- **复核/门禁：** 实际路由/View 的精确 HTML、单一壳层、全部 issue 对 null/空/有商品 cart 的优先级、两种服务异常和 ready 表单测试通过，独立复核无需修复。专项主题 **77/77**（新增 7 项），根 Backend **4 套件/27 项**、Storefront **214/214**，共 **241 项**，0 失败/跳过；主题是 Storefront 子集，不重复累加。根 lint/typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 与 `env -i` 纯占位 Compose 配置校验、`env -i` 显式 PATH/HOME 和公开占位完整 Backend/Storefront 根 build 均 exit 0；diff 与全部未跟踪文件尾随空白检查通过。Node `MODULE_TYPELESS_PACKAGE_JSON`、正常构建遥测与未配 Redis 时 fake Redis 提示为非阻断输出。
- **限制/操作：** 仅记录前序实现与独立复核证据，不声称浏览器、hydration、视觉或 live HTTP/Medusa 验证；未启动服务或调用外部 API。全站 UI-only、第二站点/独立部署、运行时主题切换和支付/订单限制不变。本次只更新四份文档并做 diff/status/空白检查，不重跑门禁，不改源码/env/CLAUDE、暂存、提交或推送，保留其他既有改动和历史阶段计数。

### CatalogNotice 展示层抽取验证（2026-11-29，独立复核报告）

- **展示职责：** default theme 新增 `src/themes/default/catalog-notice-view.tsx` 的 `CatalogNoticeView`，同步、prop 驱动、零 import，只接收 `title`/`message`/`retryHref` 三个纯字符串；输出与抽取前内联 markup **逐字节一致**（`section.notice[role=status][aria-labelledby=notice-title]`、`h1#notice-title`、`p`、原生 `<a class="button">Try again</a>` 与整请求重试注释保留）。它是**中性功能占位展示**，不是最终 UI 设计。
- **平台不变量：** `src/components/catalog-notice.tsx` 保留 `error: unknown` 处理、`CatalogError` 分类与安全的 `catalogErrorMessage` 映射，只向主题传三个字符串 props，原始错误不跨主题边界。`/store` 保持分页感知重试（`/store?page=N`），`/store/[handle]` 仍经 `productHref(handle)` 编码重试，成功空商品仍在上游 catch 之外调用 `notFound()`，metadata/JSON-LD/canonical 不变。
- **复核与门禁：** 根 `npm test` 为 Backend **4 套件/27 项**、Storefront **225/225**，0 失败/取消/跳过；`tests/theme-boundary.test.mjs` **88/88**（为 Storefront 子集，不重复累加）。根 lint/typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 与 `env -i` 纯占位 Compose 配置校验、`env -i` 显式 PATH/HOME 与公开占位完整根 build 均 exit 0；`git diff --check` 与全部未跟踪文件尾随空白检查通过。保留既有 Node `MODULE_TYPELESS_PACKAGE_JSON`、Backend 实验性 VM Modules 与构建 fake Redis 等非阻断提示。
- **限制与操作：** 证据限于静态渲染、源码等价与边界测试，不是浏览器、hydration、视觉或 live Medusa 验证；未启动服务或调用外部 API。全站 UI-only、多站点、运行时主题切换、支付/订单与生产限制不变。本次只更新四份文档并执行 diff/status 与未跟踪文件空白检查，不重跑门禁，不改源码/env/CLAUDE，不暂存、提交或推送，保留其他既有改动与历史阶段计数。

## 1. 目标

当前项目的长期目标不是为一个站点制作一次性 Storefront，而是建立一个可重复用于多个 B2C 站点的前端基座：

- 每个站点在不同服务器部署自己的 Medusa Backend 实例。
- 每个站点拥有独立的 PostgreSQL、Redis、对象存储、密钥、业务数据和域名配置。
- 所有站点复用同一套 Backend 源码版本和 Storefront Adapter 代码。
- 每个站点只替换 Next.js 前端的 Theme、shadcn/ui 组件、页面 View、品牌配置和站点文案。
- UI 更新只重新构建并部署对应站点的 Storefront 镜像，不修改该站点的 Backend 源码、数据库结构或 Medusa Store API。

这里的“重复利用 Backend”指复用 Backend 的代码和镜像模板，并为每个站点运行独立实例；不是让多个站点共享同一个正在运行的 Backend、数据库或购物车数据。

## 2. 关键概念

### Medusa Backend

Medusa Backend 是每个站点独立运行的 Commerce 后端，负责商品、价格、库存、购物车、配送、订单、通知和外部 provider。不同站点可以运行同一版本的 Backend 镜像，但必须使用独立的运行时配置和数据资源。

### Storefront

Storefront 是一个完整的 Next.js 应用，包含：

```text
Next.js 运行时
+ React 页面和组件
+ Tailwind / shadcn/ui
+ Medusa Storefront Adapter
+ 站点 Theme
```

当前的 `apps/storefront` 就是这种应用。它不是只有 UI 的静态包，也不是一个独立的 Medusa 官方插件。

### Storefront Adapter

Storefront Adapter 是运行在 Next.js 服务端边界内的一组前端代码，不是当前单独运行的容器。它负责：

- 调用 Medusa Store API。
- 读取和解析 Region、Sales Channel 和 publishable key。
- 投影商品、变体、购物车和 Checkout 的公开模型。
- 处理 HttpOnly 购物车 Cookie、Origin 校验和安全错误。
- 为 Server Components、Route Handlers 和客户端变更控件提供稳定接口。

如果以后将 Adapter 抽成独立 npm workspace package，它在生产构建时仍然会被编译进各个站点的 Next.js Storefront 镜像。

### Theme / View

Theme / View 是站点差异的主要来源，包括：

- 页面布局。
- Header、Footer 和导航。
- 商品卡片、商品详情和规格选择器。
- 购物车和 Checkout 的视觉表现。
- Tailwind v4 CSS variables。
- shadcn/ui 组件组合。
- Logo、字体、色彩、间距、动画和站点文案。

## 3. 目标运行拓扑

```text
站点 A
浏览器
  -> Storefront A（Next.js + Adapter + Theme A）
  -> Medusa Backend A
  -> PostgreSQL A / Redis A / Object Storage A

站点 B
浏览器
  -> Storefront B（Next.js + Adapter + Theme B）
  -> Medusa Backend B
  -> PostgreSQL B / Redis B / Object Storage B
```

每个 Storefront 只连接自己站点的 Backend。站点之间不共享购物车 Cookie、数据库、publishable key、销售渠道或业务数据。

## 4. 当前仓库中的对应关系

当前 Storefront 的主要平台层位于：

- [`src/lib/medusa-http.ts`](../apps/storefront/src/lib/medusa-http.ts)：共享 Medusa HTTP transport。
- [`src/lib/store-api.ts`](../apps/storefront/src/lib/store-api.ts)：Region、商品和变体 API，以及公开商品模型投影。
- [`src/lib/store.ts`](../apps/storefront/src/lib/store.ts)：server-only 运行时环境读取和 Store API 入口。
- [`src/lib/catalog.ts`](../apps/storefront/src/lib/catalog.ts)：`Product`、`Variant`、`Price` 等可序列化公开模型。
- [`src/lib/cart-*`](../apps/storefront/src/lib)：购物车 Cookie、校验、服务和 Medusa API 适配。
- [`src/lib/checkout-*`](../apps/storefront/src/lib)：地址、配送方式和 Checkout 服务。
- [`src/app/api/cart/route.ts`](../apps/storefront/src/app/api/cart/route.ts)：同源购物车写入边界。
- [`src/app/api/checkout/route.ts`](../apps/storefront/src/app/api/checkout/route.ts)：同源 Checkout 写入边界。

这些平台层代码不应因为更换品牌视觉而被重写。UI 组件应只接收经过 Adapter 过滤的 `Product`、`Variant`、`Cart`、`Checkout` 等模型，不应直接接收任意 Medusa 原始响应。

## 5. 不可变平台层与可替换展示层

### 平台层：默认冻结

```text
src/lib/medusa-http.ts
src/lib/store-api.ts
src/lib/store.ts
src/lib/catalog.ts
src/lib/cart-*
src/lib/checkout-*
src/app/api/cart/route.ts
src/app/api/checkout/route.ts
```

平台层负责协议、安全和业务边界，主要变更原因应是 Medusa API 契约或平台能力升级，而不是换站点设计。

### 展示层：每个站点可以替换

```text
src/app/globals.css
src/components/ui/
src/components/storefront/
src/themes/
src/app/store/ 页面 View
src/app/cart/ 页面 View
src/app/checkout/ 页面 View
```

推荐把页面整理成 Controller + View：

```text
Next.js page / route
  -> 读取平台层数据并处理安全错误
  -> 生成稳定的页面 View Model
  -> 渲染可替换的 Theme View
```

一次性的前端整理可以让 `src/app` 中的页面只负责数据协调，而将实际 JSX 视觉结构放到 `components/storefront` 和 `themes` 中。完成后，创建新站点主要只需要替换展示层。

目标目录可以逐步演化为：

```text
apps/storefront/src/
├── app/                         # 稳定路由和页面 controller
├── lib/                         # 稳定 Medusa Adapter
├── components/
│   ├── ui/                      # shadcn/ui 基础组件
│   └── storefront/              # 站点页面 View 和业务展示组件
├── themes/
│   ├── default/
│   ├── site-a/
│   └── site-b/
└── app/globals.css              # Tailwind v4 与主题 token
```

不要求立即按这个目录移动所有文件；先建立依赖边界比立即大规模重命名更重要。

## 6. 每个站点的运行时配置

不同站点使用不同值，但保持同一套变量契约：

```env
MEDUSA_BACKEND_URL_INTERNAL=http://backend-server:9000
NEXT_PUBLIC_MEDUSA_BACKEND_URL=https://api.example.com
NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY=pk_replace_at_deploy_time
MEDUSA_SALES_CHANNEL_ID=sc_replace_at_deploy_time
NEXT_PUBLIC_DEFAULT_REGION=us
NEXT_PUBLIC_BASE_URL=https://shop.example.com
```

约束：

- `NEXT_PUBLIC_DEFAULT_REGION` 是两位国家代码，不是 Medusa Region ID。
- 每个站点使用自己的 publishable key 和 Sales Channel。
- `MEDUSA_BACKEND_URL_INTERNAL` 只给 Next.js 服务端使用。
- `NEXT_PUBLIC_BASE_URL` 必须与站点公开 origin 一致。
- 后端 `STORE_CORS` 必须允许对应 Storefront origin。
- 真实凭据只能由部署环境注入，不能写入 Theme、源码、镜像层或普通文档。
- 如果多个站点使用同一个 Backend 代码版本，也仍然应使用不同的数据资源和密钥。

## 7. 镜像和版本策略

当前 [`apps/storefront/Dockerfile`](../apps/storefront/Dockerfile) 将 Next.js 应用、Adapter 和 UI 一起构建为 Storefront 镜像。GHCR 发布流程见 [`publish.yml`](../.github/workflows/publish.yml)。

概念上的站点镜像可以是：

```text
ghcr.io/wxylkxyzz/medusa-storefront:theme-a-v1.0.0
ghcr.io/wxylkxyzz/medusa-storefront:theme-b-v1.0.0
```

当前发布流程已经使用 `main` 和 `sha-<commit>` 标签。生产部署优先使用不可变的 SHA 标签或 digest；`main` 只适合开发或明确允许自动跟随的环境。后续可以增加站点 Theme 的语义化 tag，但 tag 必须对应确定的源码构建。

### 只修改 UI 时

```text
更新 Theme / shadcn / 页面 View
  -> 构建新的 Storefront 镜像
  -> 更新目标站点的 Storefront tag
  -> Backend、数据库和迁移保持不变
```

### 修改 Adapter 时

如果只是 Adapter 仍兼容现有 Medusa Store API，可以只发布新的 Storefront 镜像。如果需要 Backend 新 API、模块、数据库字段或 provider 能力，则需要为 Backend 和 Storefront 建立兼容版本，并按受控迁移流程发布。

## 8. 新站点的标准流程

```text
1. 选定 Backend 版本和 Storefront Adapter 版本。
2. 为站点准备独立的数据库、Redis、对象存储和密钥。
3. 初始化该站点的 Store、Region、Sales Channel 和 publishable key。
4. 选择或创建 Theme、shadcn 组件和页面 View。
5. 使用站点环境变量构建 Storefront 镜像。
6. 运行 lint、typecheck、离线测试和 production build。
7. 使用真实站点 Backend 做 Storefront HTTP / 浏览器验收。
8. 部署不可变的 Backend 和 Storefront 镜像 tag。
9. 后续 UI 更新只替换 Storefront 镜像。
```

## 9. 适用边界

只替换 UI 的前提是站点共享当前的业务契约：

- 商品列表和详情。
- 变体和规格选择。
- 区域价格和库存状态。
- 访客购物车。
- 地址和配送基础流程。
- 当前已实现的 Checkout 边界。

如果某个站点需要会员、积分、订阅、B2B 报价、特殊订单字段、客户账户或新的支付能力，则可能需要扩展 Adapter、Backend 或外部服务。UI 不能替代不存在的后端业务能力。

当前项目已通过 Medusa 内置 Manual Provider（`pp_system_default`）实现 payment collection/session、订单完成、确认页与 Admin capture 的本地闭环；Stripe/Elements 在线卡支付、webhook 与最终线上购买仍未实现。新的 Theme 只能改变已实现状态的展示，不能把未实现能力标记为已完成。

## 10. Architecture Freeze V1 当前实现状态

V1 已在当前单站 Storefront 中逐步落地：`src/themes/default/` 是静态 default theme presentation boundary，包含主题 descriptor、shell header/footer、`HomeView`、catalog view、`ProductDetailView`、`ProductNotFoundView`、`GlobalNotFoundView`、Cart visual View、`CheckoutView`、`ShippingView`、`ReturnsView`、共享 `PolicyShell`、公开模型 type-only contract 和 token 层。目录路由继续协调分页、数据与错误；详情路由保留数据获取、错误、404 和 SEO 职责。Cart 路由继续拥有服务端读取与恢复，`CartContents` / `useCartMutation` 继续拥有客户端交互协调；Checkout 的 `CheckoutForm` 保留客户端 controller 与 mutation，`CheckoutView` 负责展示，服务端 `/checkout` controller 保留状态加载与恢复。`app/store/layout.tsx` 保留为兼容入口，`ProductImage` 为兼容客户端岛，`VariantPicker` 与平台安全边界未移动。

这不是 runtime theme switching、多站点部署或第二套主题的证明。主题不直接导入 Medusa SDK、transport、server service 或 route handler；购物车/Checkout mutation、安全校验、SEO、shipping 和 payment 边界保持在原有 platform/controller 层。当前发布工作流仍同时构建 Backend 与 Storefront 镜像，不能描述为已实现的 Storefront-only 发布。

后续工作仍包括在保留客户端交互与安全边界的前提下迁移其余共享展示组件。静态首页、商品详情、商品专属嵌套 404、全局 404 占位基线、Cart、Checkout、订单确认与 Shipping/Returns 展示层已抽取，不再列为待办；全局 404 只是占位/基线，最终品牌视觉仍是单独设计工作；Checkout 无活动/空购物车视觉分支已抽取，但 recovery 展示片段仍有内联部分，不能称为全部恢复分支展示抽取完成；404 判定仍归平台。Cart/Checkout 的服务端恢复与客户端 mutation 控制、policy resolution 与运行时业务规则仍留在原层，并非整个业务流程已主题化。阶段一 Manual Payment 订单闭环已实现并通过真实本地验收；Stripe/Elements、webhook 在线卡支付、客户账户、订单历史和最终品牌 UI 仍待后续。Next.js 升级、package 抽取、真实 multisite 与 runtime theme switching 均未在本轮实施。

### CartFeedback 展示层抽取验证（2026-11-30，独立复核报告）

- **展示职责：** default theme 新增 `src/themes/default/cart-feedback-view.tsx` 的 `CartFeedbackView`，作为 `"use client"` 展示视图，只接收 `pending` 与 `result`，唯一导入是 type-only `MutationResult`（经 `public-model-contract`）。markup 与抽取前逐字节一致：`div[aria-live="polite"][aria-atomic="true"].cart-feedback`、pending 的 `p[role=status]` "Updating cart…"、settled 的 `p[role=status|alert]`、uncertain 的 `/cart` 重载链接；pending 优先于陈旧 result，pending 时抑制 uncertain 重载链接，消息以 React 文本渲染而非原始 HTML。它是**中性功能占位 UI，不是最终品牌/UI 设计**。
- **平台不变量：** `components/cart-feedback.tsx` 变为薄客户端兼容再导出（`CartFeedbackView as CartFeedback`，无自有 markup）；`components/cart-mutation.tsx` 的 `useCartMutation` hook body 未变，仅把内联组件替换为再导出；Cart `ResetCart`、`VariantPicker`、`CartContents`、Web Locks 与 mutation 行为仍在主题之外。`variant-picker.tsx` 与 `cart-contents.tsx` 仍从 `./cart-mutation` 导入 `CartFeedback`，命名导出身份端到端保持（`CartFeedback === CartFeedbackView`）。
- **复核与门禁：** 专项 `theme-boundary.test.mjs` **91/91**；根 `npm test` **228/228**；根 `npm run lint` 与 `npm run typecheck` exit 0；`COMPOSE_DISABLE_ENV_FILE=1` 与 `env -i` 纯占位值下 `docker compose -f infra/local/compose.yaml config --quiet` exit 0；`env -i` 显式 PATH/HOME 与公开占位变量（Backend `http://127.0.0.1:9`）下完整根 `npm run build` exit 0，Next.js 15.5.29 production build 通过，`/cart` 与 `/checkout` 保持动态；`git diff --check` exit 0，全部 30 个未跟踪文件尾随空白扫描无匹配。
- **限制与操作：** 未做浏览器、hydration、视觉、live Medusa、multisite、支付或订单验证；未启动服务、读取真实 env/凭据或调用外部 API。全站 UI-only、多站点、运行时主题切换、支付/订单与生产限制不变。本次只更新四份文档并执行 diff/status 与未跟踪文件空白检查，不重跑门禁，不改源码/env/CLAUDE，不暂存、提交或推送，保留其他既有改动与历史阶段计数。

### ResetCart 展示层抽取验证（2026-11-30，独立复核报告）

- **展示/控制边界：** `ResetCartView` 现由 default theme 拥有 reset 控制的纯展示（警告文案、按钮、反馈），`ResetCart`/`useCartMutation` 仍是拥有 reset mutation、Web Locks、pending/uncertain 门控与 router refresh 的客户端 controller；它仍是**中性功能占位 UI，不是最终品牌/UI 设计**。
- **复核与门禁：** 专项 `theme-boundary.test.mjs` **229/229**；根 `npm test` **Backend 27/27、Storefront 229/229**；根 lint/typecheck、隔离纯占位 Compose config 与占位公开变量下完整 production build 均 exit 0；`git diff --check` 与未跟踪文件尾随空白扫描通过。
- **限制与操作：** 未做浏览器、hydration、视觉、live Medusa、multisite、支付或订单验证；未启动服务、读取真实 env/凭据或调用外部 API。全站 UI-only、多站点、运行时主题切换、支付/订单与生产限制不变。本次只更新四份文档并执行 diff/status 与未跟踪文件空白检查，不重跑门禁，不改源码/env/CLAUDE，不暂存、提交或推送，保留其他既有改动与历史阶段计数。

### Cart/Checkout 页面级 header 展示层拆分验证（2026-11-29，本次复核）

ready-state 的 Cart 与 Checkout 页面 header JSX 已委托静态 default theme `CartPageHeaderView` / `CheckoutPageHeaderView`；两者无 props、同步导出，精确保留原文案、markup 与 classes。路由仍拥有数据读取、恢复分支、metadata/dynamic、`StoreLayout` 及客户端 controller，ready 分支仅委托展示，不代表最终品牌/UI 设计。专项主题边界 **89/89**、Storefront **226/226**、Backend **4 套件/27 项**通过；根 lint、typecheck、隔离 Compose 配置、占位公开变量 production build、`git diff --check` 与未跟踪文件尾随空白检查均通过。未做浏览器、hydration、视觉或 live Medusa 验证；multisite、支付/订单和生产限制保持不变。

### ProductImage 展示层抽取验证（2026-11-30，独立复核报告）

`ProductImageView` 现拥有安全输入后的图片/占位展示 markup；`ProductImage` controller 保留 `safeImageUrl` URL policy、`failedSrc` 状态、浏览器 `onError` 转换、兼容入口及加载/referrer 行为契约。只有已验证 URL 传入 View；图片属性、占位可访问性、eager/lazy、`no-referrer` 与失败 fallback 未变。`VariantPicker` 仍是独立客户端交互岛，购物车、目录和商品详情行为保持不变。该边界是**中性功能 placeholder/media 展示层，不是最终品牌/UI 设计**。主题导出与 boundary tests 正确。

专项主题/目录测试 **99/99**、根测试 **230/230**（Backend 27）通过；lint、typecheck、隔离 placeholder-only Compose config、隔离公开环境完整 build、`git diff --check` 与未跟踪文件空白检查通过。未做浏览器、图片实际加载、hydration 或视觉验证；本轮未启动服务、provider、真实环境或调用外部 API。本次仅更新文档并执行最终 diff/status/空白检查，不重跑门禁、不改源码/env/CLAUDE、不提交或推送。

## 11. V1 尚未提供的保证

以下能力不能从当前单站点 default theme boundary 推导出来，当前仓库也没有把它们作为已实现能力：

- 没有第二个已部署或已验收的站点；站点 B 仍是目标拓扑示例。
- 没有独立的多站点部署模板、环境编排模板或站点级发布配置。
- 没有按站点拆分的 CI/CD pipeline；现有发布工作流仍按仓库构建 Backend 与 Storefront 镜像。
- 没有 Adapter 与 Backend 的版本兼容性自动检查、矩阵验证或升级门禁。
- 没有运行时主题切换、按请求选择主题或主题热加载；当前 `default` 选择是构建期静态边界。

因此，“可复用建站基座”在本轮只表示已建立平台层与默认展示层的依赖边界，不表示第二站点、独立部署、独立交付流水线或自动兼容性保证已经可用。

### 官方 DTC shell 临时适配（2026-11-30，stage 3 已验证）

本阶段仅调整 `themes/default/layout.tsx`、`tokens.css` 与 `app/globals.css` 的 presentation：default theme shell 采用官方 DTC starter 的临时视觉方向，未改变平台/controller、真实数据读取、路由或既有链接。shell 保持 skip link、header、命名主导航、`main#main-content.store-shell`、footer 和 `Payment not configured`；不增加国家路由、账号、搜索、collections、依赖或客户端平台逻辑。该适配是临时 UI baseline，不是最终品牌设计。

`theme-boundary.test.mjs` **96/96**、根测试 **233/233**，根 lint/typecheck、隔离 Compose config、占位公开变量下完整根 build、`git diff --check` 与未跟踪文件尾随空白扫描均通过。focus 与响应式 shell 选择器仍在；无浏览器，sticky header、focus ring、footer 渲染和整体视觉未验证。Stripe/payment/order、最终 UI、browser/visual/live Medusa、production/staging 与 multisite 继续保持等待状态；既有历史计数不被本轮替换，本次只更新文档、不启动服务、不改源码/env/CLAUDE、不提交/推送。

### 首页官方 DTC hero 临时适配（2026-11-30，stage 4 已验证，分支 `ui/official-dtc-local-test`）

本阶段只调整 default theme 首页 hero 的 presentation：`themes/default/home-view.tsx` 保留静态、无 props、单一 `main.page-shell`、`aria-labelledby="page-title"`、现有 eyebrow/`h1`/lede 文案与 `/store`、`/cart` 两个链接，并将两个 CTA 归入新增居中 `.hero-actions`（`Browse products` 主 `.button` + `View cart` `.secondary-link`）；`app/globals.css` 仅做首页作用域样式（`.hero` 从共享 `.hero, .card` 拆出为无卡片居中 hero，新增 `.hero-actions`/`.secondary-link`，更宽 `.page-shell` gutter 与移动端全宽堆叠）。`HomeView` 仍只导入 `next/link`，无 props、client directive、数据访问或平台导入；`app/page.tsx` 委托、路由、controller 与真实数据读取边界不变。该适配采用官方 DTC starter 的临时视觉方向，是临时 UI baseline，**不是最终品牌/UI 设计**。

门禁：专项 `theme-boundary.test.mjs` **96/96**、根测试 **Backend 27/27、Storefront 233/233**、根 lint/typecheck、隔离 Compose config（占位值）、占位公开变量下完整根 build 均 exit 0，`git diff --check` 与 32 个未跟踪文件尾随空白扫描干净。无浏览器，hero 间距/字体/无卡片观感未视觉验证；Stripe/payment/order、最终 UI、browser/visual/live Medusa、production/staging 与 multisite/runtime switching 继续保持等待状态；既有历史计数不被替换，本次只更新文档、不启动服务、不改源码/env/CLAUDE、不提交/推送。

### 商品目录与详情页官方 DTC 临时适配（2026-11-30，stage 5 已验证）

`CatalogView` 与 `ProductDetailView` 完成官方 DTC starter 方向的临时 presentation 适配：目录增加 heading/count、响应式媒体 wrapper、卡片层级、编码详情链接和分页 variants；详情增加标题 ARIA 标注，同时保留 breadcrumbs、gallery、`ProductImage`、`VariantPicker`、SKU/inventory/preorder 与安全文本。`globals.css` 增加 4/3/2/1 列断点、卡片 aspect ratio/hover/focus、分页、详情双栏与图库比例、移动端堆叠及 reduced-motion，并作用域化目录标题样式。它仍是中性 placeholder UI，不是最终品牌设计。

Theme View 之外的契约未变：目录/详情 controller、Adapter/public model、路由动态渲染、SEO/metadata、canonical/JSON-LD、Region projection、Medusa 主单位金额、variant 交互、图片 controller 的 URL policy 与失败 fallback 均保持不变。专项 `theme-boundary.test.mjs` **106/106**、根 `npm test` **233/233**（Backend 27、Storefront 233）、lint/typecheck、隔离 Compose config、占位 production build、`git diff --check` 与未跟踪文件空白扫描均通过。未做浏览器视觉、响应式 viewport 或 live product E2E；远程图片加载/失败仍未被浏览器验证。最终品牌 UI、payment/order、production/staging、multisite/runtime switching 仍未实现。本次仅更新文档，不启动服务、不改源码/env/CLAUDE、不提交/推送。

### Cart 官方 DTC 临时视觉适配（2026-12-01，已验证）

`cart-view.tsx` 与 `reset-cart-view.tsx` 采用官方 DTC starter 方向的临时 presentation：媒体框、行层级、价格/数量/移除控件、summary/sidebar、空购物车 CTA、feedback/reset 展示、移动端堆叠与 reduced-motion。主题只拥有展示；Cart controller、cookie/Origin、Web Locks、mutation callbacks、pending/uncertain 门控与恢复、`ProductImage`/`ResetCart`/`CartFeedback` 边界以及金额语义保持不变。focused Cart/theme/amount tests **106/106**、根测试 **233/233**、lint、typecheck、隔离 Compose config、占位环境完整 build 和 whitespace checks 均通过。未做浏览器视觉、hydration、responsive interaction 或 live Cart E2E；该适配是临时 UI baseline，不是最终品牌设计，Stripe/payment/order、production/staging 与 multisite 仍待后续。

### Checkout 官方 DTC 临时视觉适配（2026-12-01，已验证）

`src/themes/default/checkout-view.tsx` 与共享 `app/globals.css` 现提供官方 DTC starter 方向的临时 Checkout presentation：响应式双栏/移动端堆叠、地址/配送/支付/订单摘要卡片、字段与 focus/disabled 状态、shipping radio、商品行、层级化 totals 和 sticky summary；`tests/theme-boundary.test.mjs` 增加对应 intentional selector/markup assertions。主题只负责展示，不取得密钥、cart 身份或调用 transport；这是临时 UI baseline，不是最终品牌设计。

`CheckoutForm`/controller 仍拥有状态、mutation、shipping ownership/rollback 与 pending/uncertain 门控；地址 allowlist/autocomplete/长度约束、major-unit amounts/tax labels、安全 private projection、单一 shell、dynamic/noindex metadata、Payment unavailable/waiting 以及 no payment/order creation 均保持不变。未改变 Checkout route/controller、服务或 API 边界。

Focused checkout/theme/totals **106 passed, 0 failed**；根测试 **233 Storefront + 27 Backend**，lint、typecheck、隔离 Compose config、占位配置完整 build、`git diff --check` 与未跟踪文件 whitespace scan 均通过。未做浏览器视觉、hydration、live Checkout E2E；支付、Stripe、订单提交仍未实现。仅更新文档，未启动服务、浏览器或 live call，未改 source/env/CLAUDE、未 commit/push。

### 真实本地 Checkout 地址/配送浏览器 E2E（2026-12-01）

真实本地栈（Backend healthy、Worker、PostgreSQL、Redis、Storefront）按当前源码重建并运行。Playwright bundled Chromium `159.0.8154.6` 使用隔离 `browser.newContext()`；`e2e/checkout.spec.ts` **1 passed, 0 failed**（约 10.6 秒）。覆盖真实商品加购、地址保存、Standard Shipping USD 5.00、USD 10.00 Items subtotal、USD 15.00 Estimated total、刷新持久化，以及 disabled 的 `Payment unavailable`。page errors/非资源 console errors 均为 0，未发出 payment/session/order/complete 请求；finally 通过 UI 移除商品并清理 cookies、localStorage、sessionStorage，不生成 trace/video。

全量 Playwright 为 **4 passed, 1 failed / 5 tests**：失败是既有 catalog-cart 测试期待 `region`、当前主题实际为 `complementary` 的选择器不一致，金额内容仍正确，不是 Checkout 失败；该测试可能遗留一个匿名 cart。服务保持运行。此证据不是 Stripe、支付采集、订单完成或最终视觉/多 viewport/hydration QA；未调用 Stripe、订单、邮件或 R2。


为了让未来站点真正做到 UI-only，当前 Storefront 需要逐步完成以下一次性整理：

1. 冻结 Medusa Adapter 的输入输出和安全边界。
2. 统一 `Product`、`Variant`、`Cart`、`Checkout` 等公开 View Model。
3. 将页面中的数据协调和视觉 JSX 分成 Controller + View。
4. 将当前中性 UI 整理为默认 Theme。
5. 引入 Next.js 16、React 19、Tailwind v4 和 shadcn/ui。
6. 为 Theme 和页面 View 增加独立的离线/组件验证。
7. 扩展 CI，使 Storefront 可以生成可追踪、不可变的站点镜像 tag。
8. 不修改 `apps/backend` 业务代码，除非未来业务需求确实超出当前 Medusa API 契约。


### 真实本地 Checkout/Playwright 复跑记录（2026-12-01）

完整 Chromium Playwright 套件共 **5 tests，5 passed，0 failed**：`browser-runtime.spec.ts` 1、`app-smoke.spec.ts` 2、`catalog-cart.spec.ts` 1、`checkout.spec.ts` 1。`catalog-cart.spec.ts` 使用当前可访问的 `complementary` Cart summary landmark（不再使用过时的 `region` selector），teardown 前 best-effort 移除 cart line，并清理 cookies、localStorage、sessionStorage。诊断断言中的 page errors 与非资源 console errors 均为 0；Storefront typecheck、lint 与 `git diff --check` 通过。此前失败运行可能遗留的 disposable 匿名 cart 无法识别，未按 ID 删除，未做广泛数据库清理。未启动或停止服务，未读取或打印 key。Checkout E2E、支付/订单完成、Stripe、最终 UI、production/staging 与 multisite 仍按既有边界分别处理。

### Shipping/Returns 官方 DTC 临时视觉适配（2026-12-01，已验证）

`ShippingView`、`ReturnsView` 与共享 `PolicyShell` 增加官方 DTC starter 方向的临时 policy presentation：heading hierarchy、`aria-labelledby`、Region metadata、semantic policy card rows、responsive stacking、focus-safe back link 与 policy spacing。主题仍只接收最小公开 View props；policy resolver、Region projection/error handling、动态渲染、metadata、`getStore`、`StoreLayout` 与 route/controller 仍归平台层。USD fallback 仍为 `$5.00`、standard service、`5-7 days`、taxes not included；returns optional fields、unpublished behavior、safe escaping 与业务规则未变。

专项 theme tests **96 passed, 0 failed**；根测试 **Backend 27、Storefront 233**，lint、typecheck、隔离 Compose config、占位完整 build、`git diff --check` 与未跟踪文件 whitespace scan 均通过。未进行 policy browser E2E、视觉/hydration 或 live Medusa 验证；这是临时 UI baseline，不是最终品牌设计，也不证明全站 UI-only、multisite、runtime theme switching、Stripe/payment/order 或 production readiness。
