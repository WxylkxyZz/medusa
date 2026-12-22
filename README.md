# B2C 独立站（Medusa）

当前项目已有本地 npm workspace、Medusa Backend/Worker、Next.js Storefront、本地 PostgreSQL/Redis Compose、Dockerfile 和环境模板。Resend Notification Provider、订单确认/发货/密码重置模板与订阅器、本地 Store/Region/Sales Channel/Publishable API Key/测试商品/Manual Payment Region 关联 bootstrap 已实现并完成本地验证。Storefront 商品列表、详情、访客购物车、地址/配送 Checkout、Manual Payment 下单和订单确认页已实现；真实本地 Playwright **6/6** 通过（5 项既有基线 + 1 项 Manual Payment 下单）。本地 shipping fixture 定义 USD 5.00 flat、Standard、5-7 days、not tax inclusive；Manual Payment 使用 Medusa 内置 `pp_system_default`，下单后由 Admin capture，未在线收款。Stripe 在线卡支付和最终品牌 UI 仍未完成。Instabox 隔离部署已验收，公网 DNS/HTTPS 与正式上线验收仍未完成。

R2 文件 provider 已配置，Admin 上传、商品关联、回显与 Storefront SSR 图片 URL 已在 Instabox 隔离环境连真实 R2 验证。Manual Payment 闭环已通过真实本地 Medusa、Admin HTTP API 和 Playwright 验收。Instabox 也完成私有 GHCR 镜像按 digest 拉取、空库迁移、Caddy 回环访问和私有 R2 备份/隔离恢复。私有包为 `medusa-backend-private` 与 `medusa-storefront-private`，原公开包保留，`latest` 未推进。Caddy 仅验证主机回环 HTTP；`api.nivo.cc.cd` 和 `assets.nivo.cc.cd` 尚未解析，公网 HTTPS、正式媒体域名和 DNS 切换均未验收。空库 US Region 国家关联修复已推送于 `b4fa35b`，Instabox 复验以只读挂载注入修复脚本，已验收候选尚未包含该修复，下一候选将使用 `b4fa35b`。

## 当前文档

- [本地开发与验证](docs/local-development.md)：质量命令、运行时 key/bootstrap 设置、Manual Payment 与订单闭环、Resend 测试收件箱、商品功能、shipping fixture 及验证边界。
- [生产部署与发布](docs/production-deployment.md)：私有 GHCR 版本发布与 `latest` 推进、生产 Compose/Caddy、环境变量、站点 seed、备份与恢复演练、升级回滚及 30 分钟上线验收。
- 本地验收快捷命令：`npm run local:acceptance -- start` → `npm run local:acceptance -- e2e` → `npm run local:acceptance -- stop`；脚本不会自动修改 Windows portproxy，key 只在受保护容器流程中注入。
- [Storefront 可复用建站基座架构](docs/storefront-platform-architecture.md)：V1 已实现单站点的静态 default theme/presentation boundary，当前覆盖首页 HomeView、shell、catalog、product detail、商品嵌套 404、全局 404 占位基线、CatalogNotice 安全提示展示、cart、checkout、订单确认页、既有 cart/checkout loading 边界展示、shipping/returns policy View；明确 Adapter、public View Model、平台层与主题职责。第二站点、独立部署模板、按站点 CI/CD、版本兼容自动化和运行时主题切换仍未实现。
- [项目状态快照](docs/project-status-snapshot.md)：当前未提交工作区的只读快照，不代表已提交或已发布状态。
- [许可证](LICENSE) 与 [NOTICE](NOTICE)：MIT 授权；NOTICE 说明从 `medusajs/dtc-starter` 改编的有限概念。
- [架构图](B2C%20独立站架构图.html)：运行架构、构建部署、版本更新、数据备份和常见问题。
- [交接文档](B2C-Medusa-交接文档.md)：本地-only 的架构决策和历史资料，不随仓库分发；历史状态必须以当前源码和实际验证为准。
- [Claude Code 工作说明](CLAUDE.md)：当前项目边界、目标目录和初始化规则。

## 当前边界

- 当前项目根目录：`/home/ubuntu/Medusa`
- 开发与调试平台：本地 Linux
- 旧版 `/home/ubuntu/B2Csite`：不再使用
- InstaBox、云端浏览器和远程 Linux 调试机：不再使用
- Backend、Storefront、Docker、Compose 和基础质量脚本已创建；不新增搜索服务或搜索框

### Manual Payment 与订单闭环（2026-12-21，已验证）

- **支付方式：** Medusa 2.23 默认加载的 Manual Payment Provider（`pp_system_default`）；`bootstrap-local` 幂等保留既有 provider 并把 Manual 关联到当前 US/USD Region。
- **Storefront：** Checkout 采集必需邮箱、地址和配送方式；从 `GET /store/payment-providers` 动态加载当前 Region 已启用支付方式。Manual 诚实显示为 **Pay later / Bank transfer**，不写成在线支付。
- **下单链路：** 同源 `/api/checkout/orders` 使用 HttpOnly cart cookie，执行 create/reuse payment collection → init session → complete cart；成功后设置短期 HttpOnly `medusa_guest_order` 并清除 cart cookie，跳转 `/checkout/confirmation`。确认页只显示订单号、金额、行项目和配送方式，不把内部 order ID、邮箱、地址或 payment session 放进 URL/客户端 props。
- **防重与错误：** 客户端继续使用共享 Web Lock、ref 与 disabled/`aria-busy` 双门控，不自动重试；Medusa 同 cart complete 重试返回同一订单；库存不足返回安全 409 且不生成订单；已完成 cart 不能再改。错误分类保持地址、支付、库存、配置、后端和 uncertain 的区分。
- **真实本地验收：** Playwright **6/6**；Admin API 完成 capture 与 fulfillment；Manual 订单 `payment_status: authorized` → capture 后 `captured`、fulfillment 后 `fulfilled`；库存预留/扣减符合默认流程；订单确认邮件与发货邮件经 Resend adapter + 本地测试收件箱捕获，确认邮件包含订单号和 `USD 15.00` 总额；重复 complete 不产生重复订单或重复 `order.placed` 通知。
- **边界：** Manual 不实际在线扣款，线下确认收款后由 Admin capture；Stripe/Elements、支付 webhook、客户账户、订单历史与搜索仍未实现。公网 DNS/HTTPS、正式媒体域名、30 分钟首次上线计时、恢复数据核对和非空站点升级/回滚仍待完成，最终 UI 仍为临时功能 baseline。

### 发布镜像、生产模板与 Admin 媒体上传（2026-12-22，隔离验收完成）

- **后端独立发布：** `.github/workflows/release-backend.yml` 从默认分支手动发布私有包 `ghcr.io/wxylkxyzz/medusa-backend-private:<medusa版本>-<序号>` 的不可覆盖候选，校验 `@medusajs/*` 版本并核对 digest；`promote-backend.yml` 需验收引用与精确确认后才把相同 digest 推到 `latest`。Storefront 由 `publish-storefront.yml` 独立发布到 `medusa-storefront-private`。Instabox 验收使用这两个私有包；早期同名基础包仍为公开。版本序号与镜像 digest 以 workflow 输出为准。
- **生产模板与镜像边界：** `infra/production/compose.yaml` 提供 Postgres、Redis、一次性 `migrate`、Backend Server/Worker、外部 Storefront 镜像和 Caddy 自动 HTTPS；仅 Caddy 暴露 80/443，日志轮转，迁移成功才启动应用，默认发行镜像不含 `bootstrap-local`/`payment-fixture`/`shipping-fixture`。`bootstrap:site` 在镜像中从只读 `site-seed/index.cjs` 执行部署方 seed，本地已验证。`infra/production/validate-config.mjs` 校验 digest、域名、密钥、R2/Resend 与占位符；备份与恢复脚本为 `scripts/production-postgres-backup.sh` / `production-postgres-restore-drill.sh`，使用独立私有 R2 桶、校验和、每日 systemd timer 与无网络隔离恢复，mock 测试 **13/13** 通过。
- **Admin 媒体上传（真实 R2）：** 商品图 multipart 路由只接受 JPEG/PNG/WebP 且声明类型、扩展名和文件签名一致；单文件 5 MiB、每请求最多 4 张，Caddy 总请求上限默认 12MB。隔离生产镜像验证未登录 401、合法上传 200、伪装文件 400、超量 400、超限 413、删除 200 与静态资源 404。使用真实 R2 完成本地全流程：Admin 上传 → 关联临时商品并回显 → Storefront 列表与详情页展示 `cdn.xelora.cc.cd` 图片 → 删除商品后目录移除、详情 404 → 删除文件后绕过 CDN 缓存的 URL 返回 404（缓存直连可能短暂命中）。测试商品、文件、临时管理员与临时容器均已清理。
- **测试基线：** Backend **42**、Storefront **265**；真实本地 Playwright **6/6** 为此前通过记录。空库修复后 Backend lint/typecheck 通过。
- **Instabox 隔离验收：** 私有 GHCR 包 `ghcr.io/wxylkxyzz/medusa-backend-private` 与 `ghcr.io/wxylkxyzz/medusa-storefront-private` 已按 digest 拉取，原公开包保留，`latest` 未推进。空库迁移成功，API `/health`、Admin `/app`、Storefront `/store` 经 Caddy 主机回环 HTTP 返回 200；这不构成公网 HTTPS 验收。Admin 上传、商品关联、Admin 回显及 Storefront SSR 图片 URL 使用真实 R2 验证成功。`api.nivo.cc.cd` 与 `assets.nivo.cc.cd` 当前未解析，DNS 未切换。
- **空库初始化与备份：** `b4fa35b` 修复 US Region 国家关联误判，全新空库首次和重复初始化均通过；Instabox 复验通过只读挂载注入该修复脚本，当前后端镜像尚未包含修复。备份上传至私有 `medusa-backup` 桶的 `acceptance-20261222/` 前缀，并在无网络独立 PostgreSQL 恢复成功，找到 151 张用户表；尚未逐项核对商品、订单与关联，或启用 timer/告警。
- **剩余上线工作：** 把国家校验修复纳入生产 seed/bootstrap 并发布新镜像，从全新空卷复验；配置 DNS 后验公网 HTTPS 和媒体域名；设置每日备份、30 天生命周期及失败/超 24 小时告警；核对隔离恢复后的商品与订单；完成正式 seed、邮件、Manual 下单、30 分钟首次部署计时和非空站点升级/回滚演练。

### Storefront V1 presentation boundary

当前只落地一个单站点静态 `default` theme boundary，包含 `/store` catalog View、`/store/[handle]` 的 `ProductDetailView`、Cart 与 Checkout presentation View、`/checkout/confirmation` 的 `OrderConfirmationView`、共享 layout 壳层、品牌 tokens 和严格 type-only 的 public-model contract。Controller 仍负责真实 Store API 获取、错误处理和公开 View Model 组装；详情路由继续负责动态渲染、404、metadata、canonical URL 与 JSON-LD。Cart 仍由 `app/cart/page.tsx` 服务端读取/恢复，`CartContents` / `useCartMutation` 控制客户端交互。Checkout 中 `CheckoutForm` 保持 client-side interaction controller，负责邮箱/地址/配送/支付方式状态、selection mutations 与提交订单；default theme `CheckoutView` 只负责展示。服务端 `/checkout` 与 `/api/checkout/orders` controller 仍负责真实状态读取、payment collection/session、cookie 交付和恢复分支；无活动购物车与空购物车两处视觉分支委托 default theme `CheckoutNoActiveCartView`、`CheckoutEmptyCartView`，unavailable 与 saved-cart issue 展示也委托主题 View。Cart/Checkout 的服务不可用与 issue markup 由主题展示，安全错误映射、issue 判定及优先级仍归路由/controller；Cart 的 `ResetCart` 客户端 mutation 由 controller 作为 ReactNode slot 提供；其警告文案、按钮和反馈展示现委托 default theme `ResetCartView`，`ResetCart`/`useCartMutation` 仍是拥有 reset mutation、Web Locks、pending/uncertain 门控与 router refresh 的客户端 controller。retry/link 语义、分支顺序、服务读取、metadata、dynamic 与 `StoreLayout` 保持不变。平台层继续拥有 transport、运行时配置、cookie/Origin、Web Locks、payment/order mutation、SEO 和金额语义；主题只拥有布局、文案、组件展示和品牌 tokens。`/shipping`、`/returns` 的展示已委托 default theme 的 `ShippingView`、`ReturnsView` 和共享 `PolicyShell`；路由仍拥有数据获取、policy resolution、动态渲染与 metadata，并通过既有 `StoreLayout` 保持单一壳层。View 仅接收最小展示 props（区域仅投影所需公开字段），不接管运行时配置、政策发布判定或业务规则，原文案与规则不变。首页根路由同步委托无 props 的 `HomeView`，保留独立 `main.page-shell`，不使用 `DefaultThemeLayout` 或 `StoreLayout`；根布局、metadata 与既有 CSS 未改动。主题边界测试现覆盖 homepage/shell/catalog/product detail/商品嵌套 404/cart/checkout/order confirmation/shipping/returns；真实 multisite 仍待实现。商品嵌套 not-found 展示已委托 `ProductNotFoundView`，404 判定仍归平台；`CatalogNotice` 的展示已委托 `CatalogNoticeView`，而 `components/catalog-notice.tsx` 保留 unknown-error 处理、`CatalogError` 分类、安全 `catalogErrorMessage` 映射与分页感知重试 URL 的生成，路由/controller 边界不变；购物车/结账的服务端恢复与交互控制未迁入主题，不能据此保证全站 UI-only 替换。全局未匹配 URL 另有 `app/not-found.tsx` 占位基线：由 `GlobalNotFoundView` 在一个 `DefaultThemeLayout` 壳层内渲染中性文案与 `/store`、`/` 两个链接，属占位/基线实现，不是最终品牌/UI 设计；商品专属嵌套 not-found 仍是独立的、只继承 `/store` layout 的另一条边界。

**V1 首片最终验证（2026-11-28，运行报告）：** `theme-boundary.test.mjs` 的 14 个测试覆盖实际 `CatalogView`/layout/`ProductImage` 的 React 静态渲染、价格、链接、ARIA、分页、空目录/超页、nullable 数据、单一壳层和 import 边界。Storefront tests、lint、typecheck、production build 均通过；根 `npm test` 为 **27 Backend + 149 Storefront = 176**。production Next HTTP/SSR 使用本地 GET-only 内存 stub，已验证有商品/末页/超页/空目录、安全上游错误及无 cookie 的 `/cart`、`/checkout` 均返回 200、含预期可见内容且只有一个壳层；响应引用的编译 CSS 返回 200，六个 token 定义齐全、无未解析本地 token import。这不是浏览器/hydration 验证，也不是新的真实 Medusa E2E，不替代下文历史真实联调。报告确认两个临时进程已停止、端口关闭、临时文件移除；未使用数据库、Docker、真实 key/provider/用户 `.env` 或业务写入。本次文档整理未重跑质量命令或启动服务。

**商品详情拆分验证（2026-11-28，独立复核报告）：** 专项主题测试 **33 项**、Storefront **168 项**、Backend **4 套件/27 项**均通过，该轮根测试共 **195 项**；既有主题断言保留。lint、typecheck、Compose 配置校验和占位公开配置下完整 Backend/Admin/Storefront production build 均通过，详情路由保持动态。React 静态渲染与隔离路由测试之外，production Next 连接本地 GET-only 回环 fixture 和占位 key：带图库、无图占位、转义内容详情及列表为 200，缺失商品为 404/noindex，fixture 上游 503 显示安全提示 200/noindex；覆盖初始规格、图库顺序/优先级、价格库存、canonical/Open Graph、安全转义且可解析的 JSON-LD 和单一壳层。共 12 次 fixture GET，无非 GET 请求。这不是新的真实 Medusa、浏览器或 E2E 验证，未验证 hydration、图片实际加载或交互事件；未使用数据库、真实凭据、支付、邮件或 R2。报告确认临时工作区/进程已清理、端口已释放，`git diff --check` 通过。本次仅更新文档并执行 diff 空白检查，未重跑这些门禁或启动服务。

**Checkout 展示层抽取历史验证（2026-11-28，前序 204 项报告）：** Checkout presentation extraction 已验证并修正。`CheckoutForm` 保留 client interaction controller 职责，包括地址/配送状态、mutations、乐观配送选项选择及 mutation 失败回滚；default theme `CheckoutView` 负责 presentational UI。服务端 `/checkout` controller 仍负责加载 checkout state 与 recovery 分支。`totals-display.test.mjs` 已移除重复 mock 并改为渲染真实 `CheckoutView`；`theme-boundary.test.mjs` 增加 Checkout controller/View boundary 与 interaction coverage。根测试 **204 项（Backend 27，Storefront 177）**、lint、typecheck、Compose 配置、占位 production build 和 `git diff --check` 均通过。警告仅为既有 Node module-type、构建 fake Redis 与 Jest force-exit 提示。以上不是浏览器/hydration 或真实 Medusa E2E；Stripe/payment/order 仍未实现，浏览器 E2E 未声明。此次仅更新四份文档，未启动服务、修改源码/env、提交或推送。该轮主题边界覆盖 shell/catalog/product detail/cart/checkout；当时 policy View 和真实 multisite 仍待完成。

**CheckoutView 直接回归历史记录（2026-11-28，前序 217 项报告）：** 仅在 `theme-boundary.test.mjs` 新增 **13 项**直接 View 回归，复用 React/VM harness、实际 checkout 投影与 `ProductImage`，保留 catalog/product/cart 断言。专项 **55 项**、根 **217 项（Backend 27、Storefront 190）**通过；根 lint/typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 下 Compose 校验及隔离环境、占位公开变量下完整根 build 均通过。覆盖地址字段/回调、配送选项/不可用状态、合计/缺失价格、可访问的 disabled/pending 反馈、不可用支付控件与投影隐私。这是实际 View 静态渲染与直接 handler/callback 测试，不是浏览器、DOM、hydration、图片真实加载或新增真实 Medusa E2E。`CheckoutForm` 仍持有 pending/uncertain、mutation、乐观配送选择及失败回滚，服务端 page recovery、`ProductImage`/客户端岛、字段 allowlist、metadata 与 API 契约未变。测试轮未改源码/env 或启动服务；本次仅整理四份文档并执行 `git diff --check`，未重跑门禁、修改 CLAUDE/源码/env/Git 历史或服务，未暂存、提交或推送。

**Shipping/Returns policy View 抽取验证（2026-11-28，独立复核报告）：** `ShippingView`、`ReturnsView` 与共享 `PolicyShell` 已完成展示层抽取，兼容入口 `PolicyNotice` 保留；路由继续拥有 policy resolution、最小区域投影、动态渲染、metadata 和既有单一 `StoreLayout`。原规则和文案不变，复核覆盖安全失败/未发布状态、USD fallback/无效 metadata、金额格式化、税与零价格区分、可选退货条款、安全转义及严格主题 import 边界。根 `npm test` 为 **Backend 27/27、Storefront 197/197**，focused policy/theme **67/67**、0 failures；根 lint（另含 scoped policy ESLint）、typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 与隔离占位环境下 Compose 配置校验、隔离占位环境完整根 build、`git diff --check` 和未跟踪文件尾随空白检查均通过。前序 Checkout **217 项**保持为历史结果。本轮未做浏览器、hydration、视觉、live HTTP/Medusa、服务/provider/凭据或外部 API 验证；独立复核未发现 scoped policy 缺陷，无需修正源码。本次仅更新四份文档并执行最终 diff 空白检查/status，不重跑门禁、启动服务、改源码/env/CLAUDE 或暂存、提交、推送；其他既有工作区改动保留。首页/404、恢复分支、全站主题化、真实 multisite 和运行时主题切换均不能由此推导完成；Stripe/payment/order 与生产能力仍暂缓或未实现。

**首页展示层拆分验证（2026-11-28，独立复核报告）：** 原首页 JSX 原样迁移至 `themes/default/home-view.tsx`，除函数名外源码一致；根路由同步、无参数地返回 `<HomeView />`，默认主题入口导出该 View。`HomeView` 无 props，唯一显式运行时依赖为 `next/link`；保留独立 `main.page-shell`、单一 main/h1、文案、链接、classes 与 `aria-labelledby`，不引入共享布局或嵌套 main。根布局、metadata 和既有 CSS 未改动，其他路由/controller/platform 边界不变。根 `npm test` 为 **Backend 4 套件/27 项、Storefront 200 项**，0 失败/取消/跳过；主题边界 **63 项**是 Storefront 的子集，含新增 3 个首页测试及既有 60 项，不能重复累加。实际 React 静态渲染、空 props 路由委托、同步无参数声明和源码/编译后依赖断言均通过；根 lint/typecheck、隔离占位 Compose 配置校验、隔离占位完整 Backend/Admin/Storefront build、`git diff --check` 和 14 个未跟踪文件尾随空白检查均通过，首页保持静态生成。独立复核无需修复；未启动服务、读取环境文件/凭据或访问真实 provider/业务接口，不覆盖浏览器、hydration、视觉响应式或真实 Medusa 联调。404/恢复分支、全站 UI-only 替换、多站点、运行时主题切换及生产能力未由此完成。以上为前序验证证据，本次仅更新四份文档并执行 diff 空白检查/status，未重跑门禁、修改源码/env/CLAUDE、暂存、提交或推送，保留其他既有改动。

**商品专属 404 展示层拆分验证（2026-11-28，独立复核报告）：** 新增同步、无 props 的 default theme `ProductNotFoundView`，`app/store/[handle]/not-found.tsx` 仅委托该 View；原 `section.notice`、文案、class 与 `/store` 链接不变，View 不含 shell/main，继续继承实际 `/store` layout 的唯一外壳。主题只拥有这个嵌套边界的展示；平台仍只在已发布商品查询成功且为空后、上游 catch 外调用一次 `notFound()`，上游故障继续显示安全 `CatalogNotice`，metadata 不变，商品 `page.tsx` 未因本次抽取修改。未新增全局 `app/not-found.tsx`，未匹配 URL 保持 Next fallback。根测试 **Backend 27/27、Storefront 203/203**，0 失败/跳过；主题边界 **66/66** 已含在 Storefront 203 项内，不重复累加。根 lint/typecheck、隔离环境 Compose 配置校验、公开占位隔离环境完整根 build、diff 与未跟踪文件尾随空白检查均通过；Node `MODULE_TYPELESS_PACKAGE_JSON` 警告保留。静态精确 HTML、路由边界测试与构建不证明真实 HTTP 404 状态、初始 Next 错误壳、hydration 或浏览器视觉；本地开发文档中“自定义文案只确认存在于 hydration payload、初始 HTML 为错误壳”的历史观察未因抽取重新验证。恢复分支、全站 UI-only、多站点、运行时主题切换、支付/订单及生产限制不变。以上来自前序实现/复核，本次只更新四份文档、执行 diff/status 与未跟踪文件空白检查，未重跑门禁、启动服务、改源码/env/CLAUDE 或暂存、提交、推送。

**Cart/Checkout loading 展示层拆分验证（2026-11-28，本次复核）：** 仅将两个既有 `app/cart/loading.tsx`、`app/checkout/loading.tsx` 的 JSX 原样移至 default theme `CartLoadingView` / `CheckoutLoadingView`，边界保留为同步、无参数委托；精确文案、Unicode 省略号、`main.store-shell`、`aria-busy="true"`、单一 h1 和 `p[role=status]` 不变。View 无 props、无显式运行时导入，不增加共享布局、客户端依赖、全局 loading、额外边界或 skeleton；mutation pending 反馈不变。本次实际执行专项主题 **70/70**（新增 4 项，已含于 Storefront）、根测试 **Backend 4 套件/27 项、Storefront 207/207，共 234 项**，0 失败/取消/跳过；根 lint/typecheck、`env -i`/独立 HOME/`COMPOSE_DISABLE_ENV_FILE=1`/纯占位 Compose 校验、隔离 PATH/HOME 与公开占位完整 Backend/Admin/Storefront 根 build 均 exit 0，Backend URL 为不可达 `http://127.0.0.1:9`。diff 及 17 个未跟踪源码/测试文件尾随空白检查通过。非阻断提示包括 Node module-type/实验 VM Modules、Jest forceExit、构建 fake Redis、遥测说明和 npm 更新通知；`build-check` 加载器权限不足，已直接完成门禁，未改权限。独立复核无需修复源码，保留其他既有改动并更新四份文档；未读取真实 env/凭据、启动服务、调用 live Medusa/provider、暂存、提交或推送。未验证浏览器、Suspense streaming、hydration、视觉或真实 Medusa；是否显示 loading 取决于 suspension/navigation，不保证每次请求可见，不代表全站主题化或新业务能力。前序次数与结论保持为历史记录。

**Cart/Checkout 恢复展示层抽取验证（2026-11-28，独立复核报告）：** Cart/Checkout 的 service-unavailable 与 saved-cart issue markup 现委托 default theme views；safe error mapping、issue 判定与 branch ordering 仍由 route/controller 拥有。Cart 的 `ResetCart` client mutation 仍由 controller 作为 instantiated ReactNode slot 提供；retry/link semantics、`StoreLayout`、ready `CheckoutForm` 与 Cart normal ready View 不变。专项 `theme-boundary.test.mjs`、`cart-boundary.test.mjs`、`checkout-boundary.test.mjs` **88/88** 通过；这是 Storefront **216/216** 的子集，不另加。根测试 Backend **4 套件/27 项**、Storefront **216/216** 通过；根 lint、typecheck、隔离 Compose config、占位公开变量完整根 build、`git diff --check` 与未跟踪文件 whitespace 检查通过。既有 Node `MODULE_TYPELESS_PACKAGE_JSON`、Backend experimental VM modules 警告及 build fake Redis（未提供 redisUrl）为非阻断提示。未做浏览器、hydration、视觉或 live Medusa 验证；本次仅更新四份文档并做最终 diff/status/未跟踪文件 whitespace 检查，未重跑门禁、启动服务、改源码/env/CLAUDE 或暂存、提交、推送，保留其他既有改动。

**Checkout 无活动/空购物车展示拆分验证（2026-11-28，独立复核报告）：** 仅将 `/checkout` 的无活动购物车和空购物车 JSX 提取为静态 default theme `CheckoutNoActiveCartView` / `CheckoutEmptyCartView`，均同步、无参数、只导入 `next/link`，经主题入口导出；原文案、标签、classes、`/store` 与 `/cart` 链接和单一 `StoreLayout` 不变。路由继续拥有服务获取/读取及异常捕获 → saved-cart issue → null cart → empty lines → ready `CheckoutForm` 的优先级、issue/error 恢复、metadata 与 dynamic；ready 表单不变，unavailable 与 saved-cart recovery 展示仍内联。专项主题 **77/77**（新增 7 项），根 Backend **4 套件/27 项**、Storefront **214/214**，共 **241 项**，0 失败/跳过；77 项是 Storefront 子集，不重复累加。测试加载实际路由/View，覆盖精确 HTML、单一壳层、全部 issue 对 null/空/有商品 cart 的优先级、服务获取与读取异常及 ready 表单，独立复核无需修复。根 lint/typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 与 `env -i` 纯占位 Compose 配置校验、`env -i` 显式 PATH/HOME 与公开占位完整 Backend/Storefront 根 build、`git diff --check` 和全部未跟踪文件尾随空白检查均通过。既有 Node `MODULE_TYPELESS_PACKAGE_JSON` 警告、构建遥测及未配 Redis 时 fake Redis 提示不阻断门禁。未做浏览器、hydration、视觉或 live HTTP/Medusa 验证，未启动服务或调用外部 API；全站 UI-only、多站点与支付/订单限制不变。以上为前序实现/复核证据，本次只更新四份文档并做 diff/status/空白检查，未重跑门禁、改源码/env/CLAUDE、暂存、提交或推送，保留其他既有改动与历史报告计数。

**全局 404 占位基线验证（2026-11-28，独立复核报告）：** 新增 `apps/storefront/src/app/not-found.tsx`，只组合 `DefaultThemeLayout` + `GlobalNotFoundView`；`GlobalNotFoundView`（`apps/storefront/src/themes/default/global-not-found-view.tsx`）是静态 `section.notice`，含 "Page not found" 标题、说明文案和两个链接（`/store` 为 `.button`，`/` 为 "Back to home"），不访问平台、运行环境、metadata、`notFound()` 或 `next/navigation`。它是全局功能型 404 的**占位/基线**实现，不是最终品牌或 UI 设计。根 `npm test` 为 Backend **4 套件/27 项**、Storefront **220 项**（其中主题专项 **83 项**，为 Storefront 子集，不重复累加），0 失败/取消/跳过；根 lint/typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 与 `env -i` 纯占位 Compose `config --quiet`、`env -i` 显式 PATH/HOME 与公开占位完整根 build 均 exit 0，构建路由表出现 `○ /_not-found`（作为预渲染路由存在）；`git diff --check` 与未跟踪文件尾随空白检查通过。保留既有 Node `MODULE_TYPELESS_PACKAGE_JSON`、Backend 实验性 VM Modules/Jest forceExit 与构建 fake Redis 等非阻断提示。路由/平台边界拥有 404 处理（商品专属 404 判定仍在平台），主题只拥有中性文案与链接。本轮未做浏览器、真实 HTTP 404 状态、hydration、视觉或 live Medusa 验证；历史“初始 HTML 为 Next 错误壳、自定义文案只存在于 hydration payload”的观察未重新验证，仍是限制。上文商品专属 404 阶段“未新增全局 `app/not-found.tsx`”的记录保持为该阶段历史事实。本次只更新四份文档并执行 diff/status 与未跟踪文件空白检查，未重跑门禁、未启动服务、未改源码/env/CLAUDE、未暂存、提交或推送。

**CatalogNotice 展示层抽取验证（2026-11-29，独立复核报告）：** `CatalogNotice` 的展示已委托静态 default theme `CatalogNoticeView`（`apps/storefront/src/themes/default/catalog-notice-view.tsx`），该 View 同步、prop 驱动、零 import，只接收 `title`/`message`/`retryHref` 三个纯字符串，输出与抽取前内联 markup **逐字节一致**（`section.notice[role=status]`、`h1#notice-title`、`p`、原生 `<a class="button">Try again</a>` 与整请求重试注释均保留）。它是**中性功能占位展示**，不是最终 UI 设计。`components/catalog-notice.tsx` 仍是薄 controller：保留 `error: unknown` 处理、`CatalogError` 分类与安全的 `catalogErrorMessage` 映射，并只向主题传三个字符串 props，原始错误不跨主题边界。路由语义不变：`/store` 保持分页感知重试（`/store?page=N`，越界页经未改动的 `parsePage` 收敛），`/store/[handle]` 仍用 `productHref(handle)` 编码重试，成功空商品仍在上游 catch 之外调用 `notFound()`，metadata/JSON-LD/canonical 不变。根 `npm test` 为 **Backend 4 套件/27 项、Storefront 225/225**；`tests/theme-boundary.test.mjs` **88/88**（为 Storefront 子集，不重复累加）；根 lint/typecheck、隔离占位 Compose 配置校验、隔离占位公开变量完整根 build、`git diff --check` 与未跟踪文件空白检查均 exit 0/通过。未做浏览器、hydration、视觉或 live Medusa 验证。

**Cart/Checkout 页面级 header 展示层拆分验证（2026-11-29，本次复核）：** ready-state 的 Cart 与 Checkout 页面 header JSX 现委托静态 default theme `CartPageHeaderView` / `CheckoutPageHeaderView`（`apps/storefront/src/themes/default/cart-page-header-view.tsx`、`checkout-page-header-view.tsx`）；两者无 props、同步导出，精确保留原文案、markup 与 classes。路由仍拥有数据读取、恢复分支、metadata/dynamic、`StoreLayout` 及客户端 controller；ready 分支仅委托展示，不代表最终品牌/UI 设计。专项主题边界 **89/89**、Storefront **226/226**、Backend **4 套件/27 项**通过；根 lint、typecheck、隔离 Compose 配置、占位公开变量 production build、`git diff --check` 与未跟踪文件尾随空白检查均通过。未做浏览器、hydration、视觉、live Medusa、multisite、支付或订单验证；未启动服务、读取真实 env/凭据或调用外部 API。

**CartFeedback 展示层抽取验证（2026-11-30，独立复核报告）：** `CartFeedbackView`（`apps/storefront/src/themes/default/cart-feedback-view.tsx`）现由 default theme 拥有纯展示的 pending/result/uncertain 反馈：markup 与抽取前逐字节一致（`div[aria-live="polite"][aria-atomic="true"].cart-feedback`、pending 的 `p[role=status]` "Updating cart…"、settled 的 `p[role=status|alert]`、uncertain 的 `/cart` 重载链接），pending 优先于陈旧 result，pending 时抑制 uncertain 重载链接；消息按 React 文本渲染，不作为原始 HTML。View 只做 type-only `MutationResult` 导入，无 mutation hook、router、fetch、`@/lib/` 或平台导入。`components/cart-feedback.tsx` 改为薄客户端兼容再导出（`CartFeedbackView as CartFeedback`，无自有 markup），`components/cart-mutation.tsx` 的 `useCartMutation` hook body 未变，Cart 的 `ResetCart`、`VariantPicker`、Web Locks 与 mutation 行为仍在主题之外。`components/variant-picker.tsx` 与 `components/cart-contents.tsx` 仍从 `./cart-mutation` 导入 `CartFeedback`，命名导出身份端到端保持（`CartFeedback === CartFeedbackView`）。该展示仍是**中性功能占位 UI，不是最终品牌/UI 设计**。门禁全部实际执行并观察退出码：专项 `theme-boundary.test.mjs` **91/91** 通过；根 `npm test` **228/228** 通过；根 `npm run lint`、`npm run typecheck` exit 0；`COMPOSE_DISABLE_ENV_FILE=1` + `env -i` 纯占位值下 `docker compose -f infra/local/compose.yaml config --quiet` exit 0；隔离占位公开变量（Backend `http://127.0.0.1:9`）下完整根 `npm run build` exit 0，Next.js 15.5.29 production build 通过且 `/cart`、`/checkout` 保持动态；`git diff --check` exit 0，全部 30 个未跟踪文件尾随空白扫描无匹配。未做浏览器、hydration、视觉、live Medusa、multisite、支付或订单验证；未启动服务、读取真实 env/凭据或调用外部 API。本次仅更新四份文档并执行最终 diff/status/空白检查，未重跑门禁、未改源码/env/CLAUDE、未暂存、提交或推送。

**ResetCart 展示层抽取验证（2026-11-30，独立复核报告）：** `ResetCartView`（`apps/storefront/src/themes/default/reset-cart-view.tsx`）现由 default theme 拥有 reset 控制的纯展示：警告文案（含 "browser’s" 弯引号）、`<button className="button" disabled={pending || result?.uncertain} onClick={onReset}>Reset saved cart</button>` 与 `<CartFeedbackView pending result />`；输出与抽取前 `cart-contents.tsx` 中的内联 markup 逐字节一致，`CartFeedbackView` 是抽取前 `CartFeedback` 的等价实现。View 只导入 `./cart-feedback-view`（运行时）与 `./public-model-contract`（type-only），无 mutation、router、navigator、fetch、env 或平台导入；`ResetCartView` 与 `ResetCartViewProps` 由 default theme index 导出。`components/cart-contents.tsx` 保留 `ResetCart` 为客户端 controller：`onReset` 精确派发 `{ action: "reset" }`，pending/uncertain 门控与反馈优先级不变；命名导出 `ResetCart` 仍被 `app/cart/page.tsx` 与 `app/checkout/page.tsx`（reset-control slot）消费。该展示是**中性功能占位 UI，不是最终品牌/UI 设计**。门禁全部实际执行并观察退出码：专项 `theme-boundary.test.mjs` **229/229**；根 `npm test` **Backend 27/27、Storefront 229/229**；根 `npm run lint`、`npm run typecheck` exit 0；`COMPOSE_DISABLE_ENV_FILE=1` + 纯占位值下 `npm run compose:config` exit 0；`env -i` 显式 PATH/HOME 与 4 个公开占位变量下完整根 `npm run build` exit 0（Next.js 15.5.29 production build 通过）；`git diff --check` 与未跟踪文件尾随空白扫描通过。未做浏览器、hydration、视觉、live Medusa、multisite、支付或订单验证；未启动服务、读取真实 env/凭据或调用外部 API。本次仅更新四份文档并执行最终 diff/status/空白检查，未重跑门禁、未改源码/env/CLAUDE、未暂存、提交或推送。

**ProductImage 展示层抽取验证（2026-11-30，独立复核报告）：** `ProductImageView`（`apps/storefront/src/themes/default/product-image-view.tsx`）现拥有安全输入后的图片/占位展示 markup；`ProductImage` controller 仍保留 `safeImageUrl` URL policy、`failedSrc` 状态、浏览器 `onError` 转换及兼容入口，并继续决定加载与 referrer 行为契约。只有已验证 URL 传入 View；图片属性、占位可访问性、eager/lazy、`no-referrer` 与失败 fallback 未变。`VariantPicker`、购物车、目录及商品详情行为保持不变。该边界是**中性功能 placeholder/media 展示层，不是最终品牌/UI 设计**。主题导出与 `theme-boundary.test.mjs` 边界断言正确。

专项主题/目录测试 **99/99**、根测试 **230/230**（Backend 27）通过；lint、typecheck、隔离 placeholder-only Compose config、隔离公开环境完整根 build、`git diff --check` 与未跟踪文件空白检查通过。未做浏览器、图片实际加载、hydration 或视觉验证；未启动服务、provider、真实环境或调用外部 API。本次仅更新文档并执行最终 diff/status/空白检查，不重跑门禁、不改源码/env/CLAUDE、不暂存、提交或推送。保留其他既有工作区改动。

**VariantPicker 展示层 placeholder 拆分验证（2026-11-30，独立复核报告）：** `VariantPickerView`（`apps/storefront/src/themes/default/variant-picker-view.tsx`）现拥有商品选项、变体状态、购买状态、加入购物车控件、反馈、View cart 链接、支付说明和 noscript 的展示 markup；它是中性功能 placeholder UI，不是最终品牌/UI 设计。`VariantPicker` controller 保留 selection state、初始化/匹配、可用性与购买规则、显式变体选择、add mutation payload、pending/uncertain 门控、selection reset、回调 wiring 和 client island 边界；`ProductDetailView` 集成与 public props 未变。View 仅依赖公开格式化/可用性 helper、public type boundary、`CartFeedbackView` 与 callbacks，不含 mutation、router、fetch、环境或平台服务导入。

专项 `theme-boundary.test.mjs` **95/95**、根测试 **232/232**（Backend 27）通过；lint、typecheck、placeholder-only production build、隔离 Compose 配置、`git diff --check` 与未跟踪文件空白扫描均通过。测试覆盖精确 add payload、selection/purchase gating、markup、ARIA、form behavior、pending/uncertain disabling 与 controller/View 边界。未做浏览器、hydration、交互事件、视觉或 live Medusa 验证；本次仅更新文档并执行最终 diff/status/空白检查，不重跑门禁、不改源码/env/CLAUDE、不启动服务、不暂存、提交或推送。

第二个站点尚未部署或验收；独立站点部署模板、按站点 CI/CD、版本兼容自动化和运行时主题切换也尚未实现。当前 CI 仍构建/发布 Backend 与 Storefront 两个镜像，Storefront-only 发布门禁留待后续。该边界不代表最终品牌视觉或全站页面迁移完成；上述为历史主题改动记录，当前工作区状态见本页顶部与 2026-12-21 记录。

## Storefront 商品浏览：实现与验证

**功能实现，不是最终品牌/视觉设计：** 当前采用中性响应式界面，先打通商品浏览；最终 UI 设计是单独的设计工作。

- `/` 链接到 `/store`；`/store` 按发布状态和 publishable key 的销售渠道范围展示真实商品，每页 12 件，分页有边界及空页提示。
- `/store/[handle]` 展示名称、纯文本描述、图片/无图占位、区域价格、规格和变体选择、SKU、库存/缺货/允许预订状态。不编造商品、价格或库存；Medusa v2 金额按主货币单位处理，不再除以 100。
- 服务端运行时读取后端地址和 publishable key，按国家解析真实 Region，请求携带 `region_id`、`country_code`。两条商品路由动态渲染，API 不缓存；构建不需要可用 Backend。
- 成功查询但没有商品才返回 404；配置、区域及上游服务故障分别显示安全提示，不冒充空目录或商品不存在。图片仅接受 HTTP(S) URL，由浏览器直接加载，不经过服务端图片代理。

**自动化验证（当前基线）：** 根 lint、typecheck、`npm test` 与占位公开配置下的完整 build 通过；当前离线测试为 Backend **42**、Storefront **265**，真实本地 Playwright 为 **6** 项（含 Manual Payment 下单）。覆盖商品边界、购物车金额/数量、cookie/Origin、行归属、区域/渠道、失效购物车、地址/邮箱校验、配送选项归属、付款 provider 白名单、payment collection/session、complete union、订单确认页隐私、库存不足、同 cart 幂等重试、非自动重试写入、Web Locks、Admin 图片上传校验、SEO robots/sitemap、JSON-LD/Open Graph 及 shipping/returns policy 状态。这个验证不等同于最终视觉或多站点验收。

**真实本地运行观察：** 前序验证已覆盖 USD 10、库存 10、SKU `TEST-001`、Size `One Size`、空分页、无效页码回退、缺失商品 404/noindex 和 Backend 停止后的安全提示。当时禁用外部邮件/R2、商品无图片。本轮在保留原媒体快照后，仅关联一张合成 PNG 到 `test-product` 的 `images`/`thumbnail`；上传、公开 GET `200 image/png` 及字节一致性来自运行代理报告，Store API 关联和列表/详情图片标签也已验证。另建独立双变体验收商品（Small USD 11 / Medium USD 17），不改原商品变体。独立复核确认 `127.0.0.1:8000` 为 production Storefront 进程，列表和两个详情确实有商品而非配置错误页，空页 200、缺失商品 404；本轮运行报告的响应及 19 个客户端 JS 检查未见 key/内部地址泄漏。未进行支付、邮件或下单。

**宿主机手动验收：用户报告通过（2026-11-25）。** 在提供商品图片、Test Product 规格选择、双变体 `$11` / `$17` 切换、空分页和 404 的宿主机浏览器入口后，用户回复“已测试完成 没有问题”。这记录整体手动验收通过，不表示代理亲自观察浏览器，也不表示每项断言、hydration、响应式宽度、图片失败/恢复或 DevTools/Console 检查均已完成；没有代理操作的浏览器、截图或控制台证据。原清单保留为[验收范围与证据边界](docs/local-development.md#宿主机浏览器验收清单用户报告通过)。

**商品媒体轮清理重试已完成（2026-11-25，历史状态，非当前运行状态）：** 受保护最终状态为 `cleanup-complete`，本次重试无新的权限拒绝。保存的前后快照与原清单核对一致：原商品仅恢复媒体为 `thumbnail=null`、`images=[]`，除媒体及更新时间外业务字段相同；原商品业务哈希相同，仍为 SKU `TEST-001`、USD 10、库存 10、1 个变体，13 张受保护表的数量/内容哈希一致。QA 商品清理前精确 ID/handle 与清单一致，最终记录确认二者均无活动记录；专用 PNG 经配置的 provider 单对象删除后，读取返回 `NoSuchKey / HTTP 404`。以上为保存证据的独立核对，本次未查询实时数据库或访问 R2。实际只读检查确认 PID `81232`、`96055` 已不存在，`8000`、`9000`、`55432`、`56379` 无监听；四个服务容器均已退出，迁移容器仍退出 `0`。五个容器、原网络及 PostgreSQL/Redis 命名卷均保留且核对身份一致。8 个清单内临时文件已不存在，受保护恢复材料与最终证据保留。详见[留存与回滚边界](docs/local-development.md#当前留存与回滚边界)。

## 访客购物车：实现、验证与清理状态

- 详情页把**当前选中的可购买变体**加入真实 Medusa cart；`/cart` 支持数量更新（整数 1–99，实际库存仍由 Medusa 决定）和移除。展示真实单价、行金额和 Medusa 估算合计，不捏造税费、免费运费或最终购买总额。
- 购物车身份仅来自 HttpOnly、SameSite=Lax、Path=/、30 天 cookie，不写入客户端公开模型。cookie 策略运行时读取 `NEXT_PUBLIC_BASE_URL`：HTTP 仅允许 loopback，cookie 不带 Secure，即使 Next 运行于 production mode；生产必须 HTTPS，cookie 带 Secure。浏览器 origin 必须与配置完全相同，`localhost` 和 `127.0.0.1` 不能混用；写入只接受同源 JSON。
- 复用商品运行时后端/key/国家与 Region 解析及可选渠道配置；创建 cart 设置国家，保存 cart 必须匹配国家、Region、币种及授权渠道。加入/增加数量重新核验发布及渠道可见性，缺失/已完成/不兼容的 cart 要显式 reset；reset 仅清 cookie，不删除远端 cart/订单或转移商品，上游故障不自动清 cookie。
- 浏览器控件使用 origin-wide Web Locks，竞争操作被拒绝而非排队；无 Web Locks 时不发送写入。这不是服务端分布式锁。写入不会自动重试，结果不确定时先打开/刷新购物车核对，勿重复加购。

**真实本地 HTTP 集成（运行报告）：** 所有变更经过 production Storefront 的 `POST /api/cart`、精确 localhost Origin 和隔离 cookie；不是绕过店面直接写 Medusa。`/cart` SSR 与只读 Medusa 查询交叉确认：USD 10 商品加购成功；HTTP cookie 保存/刷新及重新打开 HTTP cookie 会话仍指向原购物车；数量 1 → 3 → 2 对应 $10 → $30 → $20，增加到 11 被拒且保持 2/$20；无效数量/变体、错误 Origin、跨站请求及另一购物车行的更新/移除均被拒；移除后为空，缺失 cart 需显式 reset。22 张受保护业务表前后哈希相同；原商品/库存未改；该购物车轮中无 checkout、订单、支付、邮件或 R2 操作。HTTP cookie 会话测试不等于真实浏览器重开验证。

**宿主机购物车手动验收：用户报告通过（2026-11-25）。** 在提供 Windows localhost 访问说明及购物车清单（选中变体加购、数量 1 → 3 → 2 对应 $10 → $30 → $20、刷新/新标签持久性、尝试 11 件库存拒绝、移除后为空）后，用户回复“测试完成没问题”。这是整体手动验收通过，不是代理浏览器实测、截图/Console 证据或逐项断言证明；不要求重做该轮验收。hydration、pending/disabled、跨标签 Web Locks、响应式、Console、浏览器重启、生产 HTTPS cookie 及真实折扣/税费/provider 行为未获独立验证。

**购物车轮清理重试已完成（2026-11-25），数据库卷和原有数据保留：** 受保护最终状态为 `cleanup_complete`，没有待处理的购物车删除或 Windows 映射清理项。重试仅临时启动原 PostgreSQL、Redis，完成后均已停止；本次独立只读复核确认项目 Node/Next 进程不存在，Linux `8000`、`9000`、`55432`、`56379` 均无监听。Backend Server、Worker、PostgreSQL、Redis 及迁移容器均为 `exited`；原 5 个容器、2 个命名卷及网络身份/挂载与保留快照一致，全部保留，未执行 `down`、`rm`、`prune` 或卷删除。预览已停止，不提供当前可用的预览链接。

- **两个空测试购物车均已精确软删除：** 保存的原自有清单与删除前快照匹配，均为空、未完成；重试记录确认无订单、支付或库存预留关联，通过 Medusa Cart Module 的 `softDeleteCarts` 仅处理这两个目标。逐个删除后验证为普通服务查询不可见、数据库保留行的 `deleted_at` 已设置。属于软删除（逻辑删除），**不是物理清除**；不声称数据库无残留。
- **原有业务数据保留：** 历史运行前后 22 张受保护业务表数量/哈希核对一致；本次重试记录另确认原 Test Product、变体、价格和库存相关记录与保留基线逐项一致，操作前后未变（`TEST-001`、USD 10、库存 10）。本次文档复核未连接已停止的数据库，重试结果依据受保护保存记录，不冒充实时数据库复验。
- **Windows 转发规则已由用户手动删除：** 用户报告已完成；本次另通过只读 Windows 注册表检查确认 `127.0.0.1:8000` 对应 portproxy 规则不存在。用户执行删除与代理直接只读确认分开记录；代理未修改 Windows 网络配置。
- 重试记录无新的权限拒绝；首次入口加载前模块导入失败、未改数据，修正临时脚本后成功执行。记录确认临时脚本已移除；历史 harness/forwarder 清理及商品媒体证据留存事实不变。
- 脱敏状态 `.claude/cart-runtime/cleanup-status.json` 与恢复材料保留，文件权限 `0600`、目录 `0700`，由 Git 忽略；不输出 cart 身份、凭据或恢复清单内容。详见[购物车运行证据与验收状态](docs/local-development.md#购物车运行证据与验收状态)。

**本次复核与文档更新边界：** 仅执行只读进程/端口、Docker、Windows 注册表及受保护保存证据核对，并更新本页和本地开发文档；未重启服务、重复删除、查询实时数据库、访问 R2、执行 cart 写入或浏览器操作，未重跑测试/lint/typecheck/build。前序重试实际执行的软删除与本次独立只读复核区分记录；没有外部邮件、支付或 R2 操作。上列质量、HTTP 与手动验收结果仍为前序证据；未改真实环境、`CLAUDE.md`、源码或 Git 历史，未 commit/push。

## 结账与 Manual Payment 订单闭环

Checkout 已实现邮箱/地址、真实 shipping option、动态 payment provider 列表、payment collection/session、complete cart 与订单确认页；Manual Payment 阶段一已打通订单，但**不等于在线收款**。

- **地址与邮箱：** 服务端严格校验允许字段、长度、控制字符、国家代码和邮箱格式；国家必须与真实 Region 一致，可将同一地址作为 billing address，通过 Medusa cart API 持久化。失败状态映射为安全错误，不自动重试非幂等写入。
- **配送：** 使用真实 Medusa shipping options 并做安全投影；服务端重新确认选项归属和库存状态后写入 shipping method。金额使用 Medusa 主货币单位，区分 Items subtotal、Shipping 与 Estimated total；本地 fixture 为 USD 5.00 flat、Standard、5-7 days、not tax inclusive。
- **支付方式：** 从 `GET /store/payment-providers` 动态读取当前 Region 已启用 provider；Medusa 内置 `pp_system_default` 显示为 **Pay later / Bank transfer**，并说明会在下单后发送付款说明，不写成在线支付；未知 provider 显示为暂不可用。
- **下单与确认：** 同源 `/api/checkout/orders` 从 HttpOnly cart cookie 校验邮箱、地址、配送、库存和 provider，执行 create/reuse payment collection → init session → complete cart；成功后设置短期 HttpOnly `medusa_guest_order` 并清除 cart cookie，跳转 `/checkout/confirmation`。确认页展示订单号、金额、行项目和配送方式，不暴露内部 order ID、邮箱、地址或 payment session。
- **幂等与错误：** 使用共享 Web Lock、ref/disabled/`aria-busy` 双门控且不自动重试；同 cart 重试返回同一订单，库存不足返回安全 409 且不建单，已完成 cart 拒绝复用；支付拒绝、地址缺失、配置和后端错误分别处理。
- **验证与边界：** 真实本地 Playwright **6/6**，Admin capture/fulfillment、库存扣减、Resend 测试收件箱确认/发货邮件、重复提交和库存竞争均已验收。Manual 不实际在线扣款，由 Admin capture 确认收款；Stripe/Elements、在线卡 webhook、客户账户、订单历史、搜索与最终 UI 仍未实现。Instabox 隔离验收已完成，公网 DNS/HTTPS、正式媒体域名、生产备份运维和非空升级回滚仍待完成。

## SEO 与公开政策页面

- `robots.txt` 允许公开目录，明确禁止 `/cart`、`/checkout` 和 `/api/`；动态 `sitemap.xml` 包含公开页面及当前可见商品详情，Backend 不可用时至少保留静态公开路由。
- 商品详情生成 canonical、产品 JSON-LD（真实价格、币种和库存状态）及 Open Graph 价格/availability 元数据；缺失商品或区域时保持 noindex，不编造价格或库存。
- `/shipping` 从 Region policy metadata 渲染公开值。对无 shipping metadata 的 USD 本地政策，当前批准值为 USD 5.00 flat、Standard、5-7 days、not tax inclusive；其它币种或无效 metadata 显示 **not published**。`/returns` 在没有已发布 return metadata 时也诚实显示 **not published**，不猜测退货期限或费用。
- 这些页面和 SEO 输出已由离线测试、typecheck、production build 及上述本地 HTTP 路由检查覆盖；未完成浏览器逐项视觉/hydration/Console 验证。

## Playwright 浏览器 smoke 验证（2026-11-30）

已记录的浏览器证据仅覆盖隔离的 production Storefront：WSL bundled Chromium `159.0.8154.6` 可用；运行时 data-URL smoke 通过 1 项，Playwright app smoke 通过 **3/3（0 failed）**。`apps/storefront/e2e/app-smoke.spec.ts` 已纳入当前 e2e 范围：`/` 返回 HTTP 200，显示 `Product browsing`，恰有一个 `main`/`h1`、一个 Store 链接和一个 Cart 链接，且无 `pageerror`/console error；未知路径返回 HTTP 404，显示 `Page not found`、`Browse products` 和 `Back to home`，恰有一个 `main`/header/footer，且无商品文案或 `pageerror`。浏览器仅产生预期的 document-level 404 resource diagnostic。验证使用占位公开环境启动了独立 production Storefront（`127.0.0.1:8000`），随后停止 PID `810349` 并移除临时日志；Storefront typecheck/lint 与最终 diff 检查通过。

这不是真实 Backend/Compose、publishable key、目录、图片、交互、hydration、视觉、多 viewport、购物车、结账、支付、订单或 live Medusa E2E；当前浏览器覆盖范围仅为隔离 production Storefront 的首页/全局 404 placeholder。它不改变中性 placeholder/final UI waiting state，也不替代既有 HTTP/SSR、真实 Medusa 或用户报告记录。

## 真实本地商品/购物车浏览器 E2E（2026-11-30，运行报告）

新增 `apps/storefront/e2e/catalog-cart.spec.ts`，对**真实本地 Medusa 栈**（PostgreSQL/Redis healthy、`backend-server` healthy `127.0.0.1:9000` `/health` 200、`backend-worker` up、Storefront `127.0.0.1:8000`）运行 Chromium `159.0.8154.6`（`@playwright/test` `1.65.1`，既有 `playwright.config.ts` 未改：`baseURL http://localhost:8000`、`trace/video: off`、Chromium）。单文件运行 `npm run test:e2e --workspace=@b2c/storefront -- e2e/catalog-cart.spec.ts` 为 **1 passed, 0 failed**（2.6s），全量 `npx playwright test` 为 **4 passed, 0 failed**（含既有 `app-smoke` 2 项与 `browser-runtime` 1 项）。Storefront 镜像先按当前工作区重建，因为 45 小时前的旧容器运行过期烘焙代码、缺少当前 404 壳层，导致既有 `app-smoke` 404 测试失败；重建后全量通过。真实 publishable key 通过受保护临时文件注入（值从未输出），用后删除；`npx tsc --noEmit` 与 `npx eslint e2e/catalog-cart.spec.ts playwright.config.ts` 均 exit 0。

断言在真实数据上执行：`/store` 200、`All products` h1、`Test Product` 卡片 `$10.00`；`/store/test-product` 200、Size `One Size`、`SKU: TEST-001`、`$10.00`、`In stock`，点击 `Add to cart` 显示 `Item added to your cart.`；`/cart` 行数量 `1`、`Estimated line total: $10.00`、`Estimated totals (USD)` 为 `$10.00`；改为 `3` 后显示 `Quantity updated.`、行与合计 `$30.00`；`Remove` 后显示 `Item removed.`、`Your cart is empty`、`Browse products`，无 cart-items 列表和合计。spec 断言 `pageerror` 与非资源 `console.error` 为空（仅忽略 `Failed to load resource: ... status NNN` 诊断），每次运行使用隔离 `browser.newContext()` 并在 `finally` 清 cookie。

只读 psql 核对：`orders=0`、`payment_collection=0`、`payment_session=0`；E2E 产生的 5 个 cart（前序运行）与本轮 2 个 cart 共 7 个，均 **0 active line items**（line items 已软删除），按清理策略未删除、需批准后处理。Backend/worker 日志仅有 GET catalog/region 与 cart POST/GET/DELETE，worker 只处理 `cart.*` 且 0 订阅者，无通知、邮件、R2、支付或订单活动。运行结束时 5 个容器（postgres、redis、backend-server、backend-worker、storefront）保持运行，卷与原有业务数据保留；分支 `ui/official-dtc-local-test` 仍为 `39ace3f`，既有未提交改动未触碰，未 commit/push，`git diff --check` 干净；`apps/storefront/test-results/.last-run.json` 为 `passed`、无 trace/video/截图。这是**仅本地、仅商品浏览→详情→购物车加购/改量/移除**的浏览器证据：不含 checkout 完成、支付/Stripe、下单、邮件、R2 商品媒体或 Windows 转发访问；UI 仍是临时功能占位，不是最终品牌视觉，也不代表生产就绪。

## 目标架构

- Medusa v2 Backend + Worker
- Next.js Storefront
- Caddy 反向代理
- Supabase PostgreSQL
- Upstash Redis
- Cloudflare R2
- Medusa Manual Payment Provider（阶段一已接入；线下 capture）
- Stripe 测试支付（阶段二，当前暂缓）
- Resend 邮件通知
- staging 彩排、受控迁移、异地备份和站外监控

## 初始化原则

1. 所有源码、脚本、配置模板和文档都放在本项目目录。
2. 从干净的 Medusa starter 开始，不复制旧版实现或旧测试数据。
3. 先建立本地 Linux 可运行的 Backend、Storefront 和基础设施，再接入外部服务。
4. 本地、staging、production 的数据库、Redis、对象存储和密钥隔离。
5. 真实密钥只通过受保护环境文件或 Secret Manager 注入，不进入代码、镜像或普通文档。

## GitHub、Docker 与发布时机

这几个步骤要分开看：Docker 和 GitHub 基线已可用，但 CI 产物不等于可上线。

- **GitHub 源码版本管理**：`origin`（`github.com/WxylkxyZz/medusa`）已配置，当前 `main` 基线为 `b4fa35b`。本轮文档改动未提交；源码版本管理与正式发布准备度分开判断。
- **本地 Docker**：Backend/Storefront Dockerfile 和 Compose 已存在，`docker compose -f infra/local/compose.yaml up --build -d` 用于本地构建和联调，不是 GHCR 发布流程。当前 Compose Storefront 启动开发模式；上面的 production build 验证是单独运行的。
- **CI/GHCR**：`quality.yml` 执行质量门禁。Storefront workflow 独立发布，Backend 通过手动候选发布与单独 promotion 流程管理。Instabox 已授权拉取指定私有 digest；匿名拉取拒绝仍未单独验证。部署固定 digest。`main` 无分支保护；依赖审计告警未在本轮处理。
- **staging/production**：Instabox 已完成私有 digest 拉取、Compose 空库迁移、Caddy 回环 HTTP、Admin/R2 上传和私有备份/隔离恢复。公网 HTTPS、正式媒体域名、首次上线计时、备份定时/告警与恢复数据核验、非空升级/回滚仍待完成。生产不能照搬本地 Compose 或本地默认密钥。

源码管理、CI 建设与业务完善可以并行；正式发布准备度单独判断，不能把“可推送源码”写成“已具备上线条件”。

## 当前待办

1. Manual Payment 阶段一闭环已完成：Checkout 动态支付方式、payment collection/session、complete cart、订单确认页、防重复提交、库存不足错误、Admin capture/fulfillment 和 Resend 测试收件箱邮件均已真实验收。Manual 仍不是线上收款，线下收款确认由 Admin capture 完成。
2. **Stripe 阶段二暂不接入**：待账户/密钥就绪后安装 `@medusajs/payment-stripe`、接 Stripe Elements、webhook 签名校验与测试模式验收；不要改订单完成链路或写成已在线支付。不新增搜索。
3. 商品媒体上传与回显已补齐：Instabox 隔离环境完成 Admin HTTP multipart 认证上传、限制检查、真实 R2 关联商品、Admin 回显及 Storefront SSR 图片 URL；公网媒体域名和浏览器实际加载尚待 DNS 后验证。
4. 继续补齐发货通知时机/追踪号、通知失败重试、订单查询/账户等业务能力，以及最终品牌 UI；当前 UI 仍为临时功能 baseline。
5. 私有 GHCR 版本发布、生产 Compose/Caddy、一次性迁移、站点 seed 入口、备份/恢复脚本和升级回滚文档已建立并有离线/隔离验证；剩余工作为发布包含 `b4fa35b` 修复的镜像、DNS 后公网 HTTPS 与媒体域名验收、定时备份/告警及恢复数据核对、30 分钟首次上线计时、非空站点升级回滚和依赖审计处置。

## 质量命令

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

以上公开值只用于构建检查；运行时必须注入真实本地 bootstrap 产生的 publishable key 和匹配的区域/渠道配置，不能把 `pk_build_placeholder` 当作可用凭据。当前离线门槛为 Backend **42** + Storefront **265**；真实本地 Playwright 为 **6** 项。设置方式见[本地开发与验证](docs/local-development.md)。

**官方 DTC shell 临时适配（2026-11-30，stage 3 已验证）：** 仅调整 default theme 的 layout/tokens 及共享 CSS presentation，采用官方 DTC starter 的临时视觉方向；平台/controller、真实数据读取、路由、既有链接和支付等待行为保持不变。shell 合约确认保留一个 skip link、header、命名主导航、`main#main-content.store-shell`、footer 及现有路由链接，并保留 `Payment not configured`。未新增国家路由、账号、搜索、collections、依赖或客户端平台逻辑；这是临时 UI baseline，不是最终品牌设计。

本轮证据：focused theme tests **96/96**、根 `npm test` **233/233**、根 lint、typecheck、隔离 Compose config、占位公开变量下完整根 build 均通过；`git diff --check` 与未跟踪文件尾随空白扫描通过。未提供浏览器，sticky header、focus ring、footer 渲染及其它视觉响应式行为仍未验证。Stripe/payment/order、最终 UI、浏览器/视觉/live Medusa、production/staging 与 multisite 继续等待；本次不扩大范围、不启动服务、不改环境或 CLAUDE、不提交/推送。

**首页官方 DTC hero 临时适配（2026-11-30，stage 4 已验证，分支 `ui/official-dtc-local-test`）：** default theme `HomeView`（`apps/storefront/src/themes/default/home-view.tsx`）的 hero 区域现采用官方 DTC starter 的临时视觉方向：`section.hero[aria-labelledby="page-title"]` 内为居中的 eyebrow `Medusa storefront`、`h1#page-title` `Product browsing`、原 lede 文案，以及新增居中 `.hero-actions` 行（`/store` 的 `Browse products` 主按钮 + `/cart` 的 `View cart` 次级链接）。`app/globals.css` 仅做首页作用域调整：`.hero` 从旧的共享 `.hero, .card` 规则拆出为居中、无卡片表面的 hero，新增 `.hero-actions`/`.hero-actions .button`/`.secondary-link`，`.page-shell` 更宽 gutter，移动端将 `.hero` 移出 bundle 的卡片 padding 并将 CTA 全宽堆叠；`.hero`/`.hero-actions`/`.secondary-link` 无其他消费者，`.card` 无剩余用户。保持静态、无 props、无 client directive/数据访问/platform 导入（仅 `next/link`），保留单一 `main.page-shell`、单一 h1、`aria-labelledby`、现有文案与两个链接；路由委托、平台/controller 边界、真实数据读取与其它页面未变。这是临时 UI baseline，**不是最终品牌/UI 设计**。

本轮证据：专项 `theme-boundary.test.mjs` **96/96**、根 `npm test` **Backend 27/27、Storefront 233/233**、根 lint、typecheck、隔离 Compose config（占位值）、占位公开变量下完整根 build 均 exit 0；`git diff --check` 与 32 个未跟踪文件尾随空白扫描干净。本轮未证实视觉间距/字体（无浏览器），首页 hero 现为无卡片设计。Stripe/payment/order、最终 UI、浏览器/视觉/live Medusa、production/staging 与 multisite/runtime switching 继续保持等待状态；历史记录保留。本次只更新四份当前文档并执行最终 diff/status/空白检查，未改源码/env/CLAUDE、未启动服务/测试/构建、未 commit/push（工作区改动保留）。

**商品目录与详情页官方 DTC 临时适配（2026-11-30，stage 5 已验证）：** `CatalogView` 现采用官方 DTC starter 方向的临时目录层级：标题与商品计数、响应式商品媒体比例、卡片信息层级、编码后的详情链接和分页变体；`ProductDetailView` 增加商品标题的 ARIA 标注，并保留面包屑、图库、`ProductImage`、`VariantPicker`、SKU、库存/预订状态和安全文本展示。`app/globals.css` 增加目录 4/3/2/1 列断点、卡片 hover/focus、分页、详情双栏/图库比例、移动端堆叠和 reduced-motion 样式；目录标题规则已作用域化，不影响 Cart/Checkout。以上仍是临时 placeholder UI，不是最终品牌视觉。

平台/controller/Adapter、路由、动态渲染、SEO/metadata、canonical/JSON-LD、Region 投影、Medusa v2 主单位金额、变体规则、图片 URL 安全策略与失败 fallback 均未改变。专项 `theme-boundary.test.mjs` **96/96**、根 `npm test` **233/233**（Backend 27、Storefront 233）、lint、typecheck、隔离 Compose config、占位公开变量 production build、`git diff --check` 与未跟踪文件空白扫描均通过。未执行浏览器视觉/响应式或 live product E2E；实际远程图片加载/失败行为仍仅由静态/controller 测试覆盖。最终品牌 UI、支付/订单、production/staging 与 multisite/runtime theme switching 继续等待。本次仅更新文档，未改源码/env/CLAUDE、未启动服务、未 commit/push，历史记录保留。

**Cart 官方 DTC 临时视觉适配（2026-12-01，已验证）：** `cart-view.tsx`、`reset-cart-view.tsx` 与共享 `globals.css` 现提供 spacious DTC cart line layout、媒体框、层级化价格/数量/移除控件、响应式 summary/sidebar、空购物车 CTA、移动端堆叠、feedback/reset presentation 与 reduced-motion 样式。Cart controller、cookie/Origin 校验、Web Locks、mutation callbacks、pending/uncertain recovery、`ProductImage`/`ResetCart`/`CartFeedback` 边界、可访问性与 Medusa 主单位金额语义保持不变；未改变 API、支付、订单或业务规则。focused Cart/theme/amount tests **106 passed, 0 failed**，根测试 **233 passed, 0 failed**，lint、typecheck、隔离 Compose config、占位环境完整 build、`git diff --check` 与未跟踪文件空白扫描均通过。未进行浏览器视觉、hydration、responsive interaction 或 live Cart E2E；最终品牌 UI、Stripe/payment/order、production/staging、multisite 仍等待后续阶段。本次仅更新文档，未启动服务、改环境/CLAUDE、提交或推送。

**Checkout 官方 DTC 临时视觉适配（2026-12-01，已验证）：** `apps/storefront/src/themes/default/checkout-view.tsx` 与共享 `app/globals.css` 现提供响应式双栏 Checkout（移动端堆叠）、地址/配送/支付/订单摘要卡片、字段与 focus/disabled 状态、shipping radio、层级化合计、商品行展示和 sticky summary；`tests/theme-boundary.test.mjs` 增加对应主题断言。`CheckoutForm`/controller、地址字段 allowlist 与校验、shipping ownership/rollback、pending/uncertain 门控、金额主单位与税标签、安全私有投影、单一 shell、动态/noindex metadata、Payment unavailable/waiting 和不创建订单行为均保持不变。专项 checkout/theme/totals **106 passed, 0 failed**；根测试 **Backend 27、Storefront 233**，lint、typecheck、`COMPOSE_DISABLE_ENV_FILE=1` 隔离 Compose config、占位配置完整 Backend/Storefront build、`git diff --check` 与未跟踪文件 whitespace scan 均通过。未进行浏览器/视觉、hydration、live Checkout E2E；支付、Stripe、订单提交仍未实现。仅更新文档，未启动服务或 live call，既有历史记录保留，未改 source/env/CLAUDE、未 commit/push。

**真实本地 Checkout 地址/配送浏览器 E2E（2026-12-01，已纠正并复跑）：** 当前源码重建的真实本地栈保持运行（Backend healthy、Worker、PostgreSQL、Redis、Storefront），使用隔离 `browser.newContext()` 的 Playwright bundled Chromium `159.0.8154.6`，单 spec `e2e/checkout.spec.ts` **1 passed, 0 failed**（约 10.6s）。测试覆盖 `/store` 200、真实 `Test Product` 加购、进入 `/checkout`、地址填写/保存、`Standard Shipping` USD 5.00、Items subtotal USD 10.00、Estimated total USD 15.00，刷新后配送与金额仍保持；`Payment unavailable` 按钮 disabled。page errors 与非资源 console errors 均为 0，payment/session/order/complete 请求均未发生；finally 通过 UI 移除商品并清理 cookies/localStorage/sessionStorage，不生成 trace/video。真实本地数据为已发布 Test Product、SKU `TEST-001`、USD 10.00、库存 10，以及本地 Standard Shipping fixture USD 5.00。

**完整 Playwright 套件已修正并复跑：** Chromium Playwright 共 **5 tests，5 passed，0 failed**：`browser-runtime.spec.ts` 1、`app-smoke.spec.ts` 2、`catalog-cart.spec.ts` 1、`checkout.spec.ts` 1。`catalog-cart.spec.ts` 已将过时的 `region` selector 改为当前可访问的 `complementary` Cart summary landmark；测试在 teardown 前 best-effort 通过 UI 移除购物车行，并清理 cookies、localStorage、sessionStorage。诊断断言中的 page errors 与非资源 console errors 均为 0。此前失败运行可能遗留的 disposable 匿名 cart 无法识别，未按 ID 删除，未做广泛数据库清理。Storefront typecheck、lint 与 `git diff --check` 均通过；本轮未启动或停止服务、未读取或打印 key。该证据不等于 Stripe/payment/order completion，也不覆盖最终视觉、多 viewport、hydration 或完整浏览器 QA；未调用 Stripe、订单完成、邮件或 R2。

**Shipping/Returns 官方 DTC 临时视觉适配（2026-12-01，已验证）：** `ShippingView`、`ReturnsView` 与共享 `PolicyShell` 采用官方 DTC starter 方向的临时 policy presentation：清晰 heading hierarchy、`aria-labelledby`、区域 metadata、语义化 policy card rows、响应式堆叠、focus-safe back link 与共享 policy spacing。policy resolver、Region/error 分支、动态渲染、metadata、`getStore`、`StoreLayout` 与 routes/controller 边界保持不变；USD fallback 仍精确为 `$5.00`、standard service、`5-7 days`、taxes not included，returns optional fields 与 unpublished 状态不变。专项 theme tests **96 passed, 0 failed**；根测试 **Backend 27、Storefront 233**，lint、typecheck、隔离 Compose config、占位配置完整 build、`git diff --check` 与未跟踪文件 whitespace scan 均通过。未做 policy 浏览器 E2E、视觉/hydration 或 live HTTP 验证；最终 UI、Stripe/payment/order、production/staging 与 multisite/runtime theme switching 继续等待。本次仅更新文档，未改源码/env/CLAUDE、未启动服务、未 commit/push。

**Manual Payment 与订单闭环（2026-12-21，已验证）：** Backend 在本地 bootstrap 中把 Medusa 内置 `pp_system_default` 幂等关联到 US/USD Region，并保留已有 provider；Resend 模板支持 Medusa `BigNumber` 总额，订单确认邮件包含订单号与 `USD 15.00` 总额。Storefront 新增必需邮箱、动态支付方式查询、诚实 Manual 文案、payment collection/session、`/api/checkout/orders` 同源下单、短期 HttpOnly order cookie、`/checkout/confirmation` 订单确认页及同 cart 幂等重试；订单 ID、邮箱、地址、payment session 不进入 URL/客户端公开模型。真实验收完成 6 项 Playwright（5 基线 + Manual Payment）；Admin API 完成 capture 与 fulfillment（订单 `pending`/支付 `authorized` → capture 后 `captured` → fulfillment 后 `fulfilled`）；TEST-001 库存按默认流程扣减、fulfillment 后预留归零；Resend adapter 经本地兼容测试收件箱捕获订单确认与发货邮件；重复 complete 返回同一订单且不重复 `order.placed` 通知；库存竞争失败返回安全 409、失败 cart 不生成订单。离线测试为 Backend **42** + Storefront **265**。边界仍为：Manual 线下收款，Stripe/Elements、客户账户、搜索、最终 UI 与真实主机/生产验收未完成。
