# Medusa 平台架构全景

更新日期：2026-12-25
用途：说明 Nivo Medusa 单机试运行架构、请求链路、组件分工、发布和备份边界。本文记录截至 2026-12-25 晚 Emily 提供的状态；本轮没有连接主机复核，不代表正式营业验收完成。

## 1. 一句话概览

顾客浏览器访问 Next.js Storefront 页面；Storefront 提供页面、路由、购物车与结账界面，并调用 Medusa Store API。Medusa Backend 对商品、价格、库存、运费、支付和订单执行业务规则及最终校验，正式业务数据保存在 PostgreSQL。浏览器不会直连 Postgres 或 Redis。

Storefront 可以与 Backend 同机，也可部署到独立平台；每个站点可以逐站编写不同前端，但需要配置对应 Backend API、publishable key 和 sales channel。正式业务数据仍由该站点 Backend/Postgres 管理。

## 2. Nivo 当前链路图

```mermaid
flowchart LR
  Browser[顾客浏览器]
  AdminUser[运营人员浏览器]
  DNS[域名解析]
  Caddy[Caddy HTTPS :443
按 Host 路由]
  Web[Storefront 容器
Next.js :8000]
  API[Backend Server 容器
Medusa API + Admin :9000]
  Worker[Backend Worker 容器]
  Redis[(Redis 容器)]
  PG[(Postgres 容器
正式业务数据)]
  Migrate[migrate 一次性容器]
  Media[R2 medusa-media
商品图片对象]
  Backup[R2 medusa-backup
私有数据库备份]
  GHCR[私有 GHCR
固定 digest 镜像]
  Resend[Resend API
待验邮件]

  Browser -->|nivo.cc.cd HTTPS| DNS --> Caddy
  Caddy -->|Host nivo.cc.cd| Web
  Web -->|页面 SSR / 同源 BFF| API
  Browser -->|Store API / Checkout
api.nivo.cc.cd| Caddy --> API
  AdminUser -->|api.nivo.cc.cd/app| Caddy
  API -->|最终业务校验、读写| PG
  API --> Redis
  Worker --> PG
  Worker --> Redis
  Migrate -->|启动前升级 schema
退出 0 = 成功| PG
  API -->|S3 API 上传商品图| Media
  Browser -->|assets.nivo.cc.cd 图片 URL| Media
  API -.->|订单/发货邮件
待验| Resend
  GHCR -.digest 拉取.-> Web
  GHCR -.digest 拉取.-> API
  GHCR -.digest 拉取.-> Worker
  PG -->|每日 pg_dump 计划链
当前自动化未验收| Backup
```

### 关键链路解释

1. **顾客浏览和下单：** 顾客访问 `nivo.cc.cd` → Caddy 终止 HTTPS，并按 Host 转发 → Storefront 前台容器（Next.js）负责页面、路由、购物车/结账 UI 与调用 API → `api.nivo.cc.cd` 的 Medusa Backend 负责商品、价格、库存、运费、支付、订单规则和最终校验 → Postgres 保存正式业务数据。Storefront 与 Backend 可分离；Nivo 当前计划两者都在同一 VPS Compose 栈。
2. **图片：** Admin 上传时 Medusa Backend 使用 S3 API 写入 R2 `medusa-media`；Postgres 保存图片 URL 以及图片和商品的关联；顾客浏览器通过 `assets.nivo.cc.cd` 读取图片对象。图片二进制不由 Postgres 保存。R2 自定义域名的 DNS/TLS 实际状态仍需单独验收。
3. **Admin：** `https://api.nivo.cc.cd/app` → Caddy → Medusa Backend/Admin → Postgres。Admin 使用 Backend 管理 API，不直接访问数据库或对象存储。
4. **后端内部：** Backend Server 对外服务 API/Admin；Worker 处理 Medusa 后台任务；Server/Worker 均连接 Postgres 和 Redis。Redis 支持 Medusa 缓存/事件/工作流/锁等模块，不是订单主数据存储。
5. **数据库迁移：** `migrate` 是一次性容器，在 Backend/Worker 启动前升级 Postgres schema。成功退出码 `0` 才允许依赖服务启动；非零应停止部署并检查日志，不应当作健康通过。

### Compose 容器职责

| 容器/组件 | 职责 | 网络/生命周期 |
|---|---|---|
| Caddy | 唯一对外 HTTP/HTTPS 入口；`nivo.cc.cd` 转 Storefront，`api.nivo.cc.cd` 转 Backend/Admin。 | Compose `edge` 网络；宿主机只发布 80/443。 |
| Storefront | Next.js 页面、路由、访客购物车、Checkout UI、同源 route handlers 和 Medusa API 调用。 | `edge` 网络；通过 `backend-server:9000` 访问内部 Backend。启动需 publishable key。 |
| Backend Server | Medusa Store/Admin API、业务规则与最终校验；连接 Postgres、Redis，并通过 S3 provider 管理商品图。 | `backend-internal` + `edge` 网络；Caddy 对外代理，不直接发布宿主端口。 |
| Backend Worker | 执行 Medusa 后台 worker 工作；和 Server 使用相同 Backend 镜像 digest。 | 连接 Postgres/Redis；单独进程，不承载浏览器 HTTP 页面。 |
| Postgres | 商品、价格、库存、购物车、订单、支付/履约关联等正式关系数据。 | 持久卷；仅 `backend-internal` 网络。 |
| Redis | Medusa Redis 模块使用的数据/协调服务。 | 持久卷；仅 `backend-internal` 网络。 |
| migrate | 按当前 Backend 镜像运行 `db:migrate`，升级 schema。 | 一次性容器；退出 `0` 才放行 Backend/Worker。 |
| R2 `medusa-media` | 商品图片/媒体对象。 | S3 API 由 Backend 写入，浏览器经配置的公开图片 URL 读取。 |
| R2 `medusa-backup` | PostgreSQL dump 与 SHA256 sidecar。 | 私有 S3 API；由独立 backup env/token 访问，目标前缀 `postgres/`。 |

**publishable key：** `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY` 是 Storefront 调用 Medusa Store API、访问对应销售渠道商品的公开通行证，不是 Admin 密码、JWT secret 或管理 token。它可发送到浏览器，只能授权公开 Store API 能力；不得把 `JWT_SECRET`、`COOKIE_SECRET`、R2 token 或 Admin 凭证作为 publishable key。key 要由 seed/Admin 创建并关联正确 sales channel。

## 3. 部署与更新链路

```mermaid
flowchart LR
  GPT[GPT 修改项目代码/模板]
  GitHub[GitHub
WxylkxyZz/medusa
main]
  CI[GitHub Actions
质量检查与构建]
  GHCR[私有 GHCR
Backend / Storefront]
  Host[or-osaka
Docker Engine + Compose]
  Caddy[Caddy HTTPS]
  Web[Storefront]
  API[Backend Server + Worker]
  PG[(Postgres)]

  GPT -->|提交代码| GitHub
  GitHub --> CI
  CI -->|发布镜像| GHCR
  Host -->|只读凭据拉取
固定 digest| GHCR
  Host -->|Compose + migrate| API
  Host -->|Compose| Web
  Caddy --> Web
  Caddy --> API
  API --> PG
```

- 代码改动先进入 GitHub `WxylkxyZz/medusa`；CI 通过质量门禁后分别构建 Backend 和 Storefront 镜像并发布到私有 GHCR。
- or-osaka 通过只读包凭据拉取镜像，部署 env 固定 `name@sha256:<digest>`，不是 `latest`。
- 更新按批准的 digest 拉取；一次性 `migrate` 先成功退出，Backend Server/Worker 才启动；Storefront 在站点初始化和 publishable key 已配置后另行启动。
- digest 固定使某次运行可重现，也让部署记录明确指向哪份镜像。回滚时可重新部署旧 digest；但**旧镜像不会自动回滚数据库 schema**。若迁移不兼容，需按备份恢复/切换流程操作，不能只改回镜像标签。

## 4. 备份链路

```mermaid
flowchart LR
  PG[(Postgres 正式数据)] -->|每日 pg_dump custom format| Dump[临时 dump + SHA256 sidecar]
  Dump -->|独立 backup token / S3 API| Bucket[R2 medusa-backup
私有 bucket]
  Bucket -->|postgres/ 前缀
计划保留 30 天| Retention[生命周期规则]
  Bucket -->|取回 dump + 校验| Drill[隔离恢复环境
无网络临时 Postgres]
  Drill --> Verify[抽查商品、订单及关联
记录 RPO/RTO]
```

目标自动链为 Postgres → 每日 `pg_dump` → 私有 R2 `medusa-backup` → `postgres/` 前缀 30 天生命周期 → 隔离环境恢复演练。应用媒体桶 `medusa-media` 与备份桶及 token 分开。**截至本文件更新时，已知仅有初始化前手动本地备份记录；自动每日链、R2 lifecycle、失败告警和恢复演练尚未验收。**

## 5. 当前部署状态（2026-12-25 晚）

以下为 Emily 提供的当晚状态报告；本轮没有连接 or-osaka 复核，因此注明为“报告状态”，不作为独立探测证据：

- 单机 Compose 部署目标为 or-osaka；Admin 已创建。
- US/USD Region、国家 `us` 和 Manual 支付 provider `pp_system_default` 已初始化。
- Storefront publishable key 已写入生产 env；文档不记录 key 的实际值。
- 报告显示 Storefront、Backend、Postgres、Redis healthy；`nivo.cc.cd`、API health 和 Admin 均返回 HTTP 200。
- **结论：基础部署完成，正在试运行/验收阶段；不是正式上线营业状态。** 本报告不证明商品齐备、真实下单端到端、邮件、备份自动化、恢复演练或正式营业门槛已完成。

## 6. 待完成与待验收

- 补充并验收商品、库存地点、配送选项、库存数量及价格。
- 验证 Admin 商品图上传至 `medusa-media`、公开 `assets.nivo.cc.cd` 读取及 Storefront 显示。
- 从访客购物车到地址/配送、Manual payment、完成订单、确认页及 Admin 订单的端到端测试；确认重复提交和库存不足语义。
- 配置 Resend 后实际验订单确认/发货邮件；未实送前不宣称邮件验收通过。
- 实现每日 PostgreSQL 备份到私有 `medusa-backup`，确认 `postgres/` 生命周期 30 天、失败/超过 24 小时未成功告警，并做隔离恢复演练及商品/订单关联核对。
- 正式域名 HTTPS、R2 自定义域名 TLS/浏览器取图和 DNS 相关验收按批准的变更窗口完成。
- 在接受真实订单前评估 or-osaka 规格：当前 2 核/1 GiB RAM、2 GiB swap。Swap 不是 RAM 替代；如资源观察出现持续换页、OOM、重启或延迟恶化，应先升级内存并复测。

## 7. 当前拓扑决策

Nivo 当前采用上文的 or-osaka 单机 Compose 基线。后续系统组件选型、A/B 托管方式、成本/限制和多站共享边界见第 8–12 节。镜像和部署模板可复用，但每个站点应独立 env、数据库/业务数据、Redis 隔离、publishable key、域名、token、seed 和备份边界。不同站点的前端可以逐站手写，不代表共享一个 Medusa 数据库。

## 8. 系统组成与平台选择

| 部分 | 职责 / 是否必须 | 可选平台与选择建议 | 成本、限制、商用、区域及运维关注 |
|---|---|---|---|
| **Storefront（Next.js）** | 顾客网页、商品展示、购物车、Checkout 和订单确认。正式售卖必须有可用店面。当前不是纯静态站，包含动态 App Router、cookies、服务端 Medusa 调用和 `/api` route handlers。 | 1) 与后端同机 Docker/Compose；2) Vercel；3) Netlify；4) Cloudflare Workers（需兼容适配和迁移测试）；5) Render/Railway Node 容器。 | 同机最少改造、运维简单，但与 API 共用 VPS 故障域。Vercel Hobby 不允许商业使用，真实店铺需商业套餐。Netlify 技术上支持 Next App Router/SSR，须核实免费额度、商用条款和超额行为。Cloudflare Workers Free 每请求 CPU 10ms，适配风险较高。Render/Railway 免费容器会休眠，不适合稳定 Checkout。静态托管不能直接承载当前 SSR/route handlers。选择时重点看 Next 15 兼容、冷启动、函数额度、带宽、商用条款及函数区域。 |
| **Backend API + Admin（Medusa）** | 商品/价格/库存、购物车、支付、订单、管理 API 和 `/app` Admin。是订单闭环核心，必须长期可用。Admin 与 API 当前同一个 Backend 服务/域名。 | VPS Docker Compose；其他能运行本项目 Medusa Node 镜像的容器平台。建议先以 VPS 运行 API 与 Worker。 | 需稳定 Node 环境、私有镜像读取、TLS、CORS、密钥管理和监控。1GB VPS 运行 API + Worker 偏紧，需实测；优先 2GB。不要把 Admin 端口裸露给无保护的公网；用 HTTPS、强认证和访问策略。Backend 区域应靠近 DB/Redis。 |
| **Worker（Medusa）** | 后台任务、事件和工作流。当前生产配置与 API server 分开运行；正式运行通常应保留。 | 与 Backend 同一 VPS/镜像的独立 worker 进程；若平台支持，可单独部署到容器实例。 | 与 API 共用代码镜像但单独进程。占用内存/CPU，需确保 Redis/DB 可达。资源很紧时不应直接删除 worker，应先确认任务语义并压测。 |
| **PostgreSQL** | 订单、商品、客户、库存等权威关系数据。正式商店必需。 | VPS 自托管 PostgreSQL；Supabase；Neon；其他托管 Postgres。 | 自托管初始成本低、网络内延迟低，但要负责磁盘、升级、备份、恢复和 HA。Supabase Free 当前 500MB、低活跃 7 天可能暂停，免费备份不可下载；不宜承载不可丢失的正式订单。Neon 有闲置 scale-to-zero/cold start，计划与恢复项须核对。商业套餐看连接数、区域、PITR、导出和恢复 SLA。每个站点原则上独立 DB/project。 |
| **Redis** | Medusa 缓存、事件总线、工作流/锁等模块的运行依赖之一；当前生产配置使用 Redis。正式拓扑按当前配置应提供。 | 与 Postgres 同 VPS Compose；Upstash；其他兼容 Redis 的托管服务。 | 自托管需维护内存、持久化和升级；Upstash 按请求/计划限额，网络 RTT 和协议兼容需验证。Redis 与 Backend 区域尽量一致。每站独立实例/数据库和凭证，避免跨站 key 混用。 |
| **图片 / 对象存储** | Admin 上传商品图，Storefront 展示图片。若需要真实商品图片则必需；可在最早纯文字试运行暂缓。 | Cloudflare R2；任意兼容 Medusa S3 provider 的对象存储。 | API 侧持有读写 token，顾客通过图片 URL 读取。设置桶权限、上传大小/类型限制、生命周期和域名。媒体桶和备份桶/凭证隔离；不要把私密备份桶公开。R2 区域选择与出站费用/媒体访问方式需按账户和顾客区域核查。 |
| **邮件（Resend）** | 订单确认、发货等通知。电商闭环的重要体验与运营能力，但本地验证可暂缓真实投递。 | Resend；兼容 Medusa Notification Provider 的其他邮件 API。 | 需验证发送域、SPF/DKIM/DMARC、额度、退信和商用政策。API key 仅放 Backend secret，不进 Storefront 客户端。邮件服务区域不是主要数据延迟路径，Backend 需能可靠出站 HTTPS。 |
| **支付 Provider** | 结账要完成付款流程。当前阶段使用 Manual Payment（Pay later），避免误导用户；Stripe 可后续替换/增加。 | 当前 Manual Provider；未来 Stripe 或其他 Medusa payment provider。 | Manual 是“稍后付款/联系付款”，不是在线收款。Stripe 需密钥、webhook、签名校验、测试到生产切换。Provider 可共享镜像代码，但各站凭据、webhook、货币/配置独立。 |
| **公网入口、DNS、TLS** | 让顾客和 Admin 安全访问 Storefront/API。正式公网售卖必须有域名、TLS 和路由。 | A：Caddy/Nginx/Traefik 与 VPS；B：Storefront 平台 CDN + VPS 反代/Caddy/托管入口。 | DNS 记录目标必须由已确认 IP/平台域名决定，不能预猜。配置 API/Storefront 的 CORS、HTTPS cookie 和回调 URL。DB/Redis 不应直接公开。DNS 切换是发布门槛，不是架构评估阶段操作。 |
| **CI、镜像注册与发布** | 构建、测试、推送 Backend/Storefront 镜像并部署。正式重复发布建议具备。 | GitHub Actions + 私有 GHCR；Storefront 自托管拉 GHCR，或平台连 Git 自动构建。 | 镜像用不可变 digest；站点配置和密钥不烘进镜像。私有包需要运行机只读拉取权限。共享的是 Backend 软件制品，不是订单数据库或站点密钥。 |
| **备份与恢复** | 订单/业务数据恢复能力。正式承接真实订单前必须有。 | pg_dump 到私有 R2；托管 DB 的 PITR/快照并保留独立导出；监控/定时任务可用 systemd 或平台调度。 | 备份≠恢复；需校验、保留策略、告警与隔离恢复演练。每站 DB 与备份对象应可区分和恢复。R2 图片生命周期和 PostgreSQL 备份策略是两件事。Redis 数据是否能重建需基于 Medusa queue/workflow 行为验证，不能一概当缓存删掉。 |
| **监控、日志、告警** | 让故障可被发现。开发/预览可轻量，生产必须至少监控健康、磁盘、内存、备份和外部依赖。 | VPS 系统监控/容器日志；托管平台指标；外部 uptime/错误监控。 | 免费额度常有限。不要只看容器健康；需要订单链路错误、Neon/Redis连接、邮件/备份失败通知。多站需要按站点区分标签和告警。 |
| **站点初始化 / seed** | 创建 Region、国家、Store、销售渠道、商品等站点数据。空库首次启用时必需，但属于部署输入，不应烘焙到通用镜像。 | 由部署方提供 site seed，在 Backend/一次性任务环境执行；或按受控 Admin 初始化。 | 每站独立数据和 publishable key。生产 seed 应可重复/有校验且不含共享站点密钥。空库迁移与业务 seed 是不同步骤。 |

## 9. 必须项与可以后置项

### 正式开店前必须具备

- Storefront 与 Backend/Admin 的可访问、受支持运行环境；Backend API 和 Admin 有 HTTPS、正确域名/CORS 和访问保护。
- PostgreSQL 和当前 Medusa 配置要求的 Redis；TLS/认证与凭据安全。
- 站点 seed/bootstrap：Region、销售渠道、发布密钥、商品/库存等最小数据。
- 可用的支付选择和明确付款文案；当前 Manual Payment 必须标为稍后付款，不可宣传成已在线支付。
- 真实订单确认链路与后台可见性；至少能发现失败。
- 商品图存储（若首发商品依赖图片）和图片读取路径。
- PostgreSQL 备份、告警、实际隔离恢复演练；服务健康与资源监控。
- Email 若承诺发送订单/发货邮件，则必须在上线前配置验证；否则要明确关闭该承诺并提供替代客服流程。

### 可后置（需明确影响）

- Stripe：可以在 Manual 闭环上线后作为独立支付工作增加；但如果首发需要即时在线支付，则不能后置。
- Vercel/Netlify 等托管 Storefront：可先和 Backend 同机，后续再拆分；拆分前要测 SSR、CORS、cookies 和 API 路径。
- 独立 CDN/多区域部署、自动扩缩容、高可用数据库：低流量早期可后置，需接受单区/单 VPS 故障风险。
- 搜索、客户账户、高级分析/营销集成和多租户控制面：当前不属于首发必要组件。
- Redis 高可用/集群：可由低规模单实例起步，但不能在没有评估 Medusa 对 Redis 中事件/工作流状态的依赖时随意关闭持久化或删掉。
- 自动化全套监控面板：可分阶段建设；至少保留健康检查、资源/磁盘、备份成功失败告警和应用日志。

## 10. 选型方式（按优先级）

| 优先级 | 要问的问题 | 影响 |
|---|---|---|
| 1. 商用条款 | 该免费计划是否明确允许商业售卖？是否会因个人用途限制而违规？ | 先排除不允许商用的计划；Vercel Hobby 不适用商业店铺。 |
| 2. 故障与恢复 | 闲置是否暂停/休眠？备份能否下载？RPO/RTO、恢复演练和告警怎么做？ | 订单数据库和 Checkout 不宜依赖不可预测唤醒或没有可控恢复路径的 Free 服务。 |
| 3. 兼容性 | 能否运行当前 Next.js SSR/route handlers，Medusa Node/worker，Postgres/Redis 连接方式？ | 静态导出不适配当前 Storefront；Workers 需要 adapter 和回归。 |
| 4. 区域/延迟 | VPS 到 DB/Redis 的 RTT；Storefront SSR 到 API 的路径；区域是否可选？ | Backend—DB—Redis 放近；Storefront edge 全球不代表其 server function 到 API 低延迟。 |
| 5. 资源与配额 | RAM、CPU、请求/函数、带宽、数据库容量、连接数、build minutes、超额行为？ | 需要看峰值和超限后的真实动作（收费、限速、暂停或请求失败）。 |
| 6. 运维负担 | 谁负责系统升级、备份、恢复、密钥轮换、日志和故障响应？ | 托管服务减少部分机器维护，但多供应商会增加账号、网络、计费和故障排查复杂度。 |
| 7. 总成本 | VPS、套餐、流量、快照、备份、超额、域名、邮件等总和？ | 不只比较“免费”标签；考虑运维时间、升级和恢复成本。 |

## 11. 多站复用：共享什么、每站独立什么

推荐的基线是一站一套运行时和数据，复用不可变 Backend 镜像和部署模板。只有明确实现并验证了多租户隔离后，才考虑共享运行时。

| 资源 | 推荐共享方式 | 每站必须独立/隔离的内容 |
|---|---|---|
| Backend 源代码与 Backend 镜像 | **共享**同一个经过测试、按 digest 固定的通用镜像；跟随 Medusa 官方版本维护一份。 | 每站部署自己的 Backend 实例/环境变量；除非产品架构另行支持，不共享运行时数据库上下文。 |
| Storefront 代码/主题基础 | 可共享平台代码、组件和构建流程。 | 站点域名、品牌主题、公开环境变量、publishable key、销售渠道和部署版本可独立。 |
| PostgreSQL | 不共享同一个普通 Medusa 数据库作为多个独立店铺的逻辑隔离手段。 | 每站独立 DB/project/凭据/备份前缀及恢复计划。 |
| Redis | 同一供应商账户可以管理多个服务，但推荐每站独立 Redis database/实例与凭据；如用 key prefix，必须先验证 Medusa 所有模块命名/队列隔离。 | 连接 URL、配额、告警、生命周期。不能因共享 Redis 造成跨站工作流/缓存/事件串扰。 |
| R2/S3 | 可共享 Cloudflare 账户/平台管理。 | 至少每站独立 bucket 或强前缀/权限边界；token 最小权限。公开媒体和私有备份必须分离。 |
| Resend | 可共享组织账户/发信基础设施（按供应商能力和风险评估）。 | 每站 sender/domain、API key、模板、发送额度/监控可隔离，避免串站和错误发信。 |
| DNS/TLS | 可共享 DNS 供应商和证书自动化方式。 | 每站独立域名/记录/站点路由、CORS 允许来源和 cookie 设置。 |
| GHCR/CI | 可共享私有镜像包、workflow、质量门槛。 | 每站部署 digest、拉取凭据、环境变量和部署权限分离。 |
| 备份/监控 | 可共享作业模板、工具和中央告警平台。 | 每站独立备份对象标识、保留/访问策略、恢复演练记录、仪表盘标签和告警联系人。 |
| Site seed/商品 | 可共享 seed 工具/格式。 | 每站的站点设置、商品、价格、库存、客户、订单与运营数据都独立；不放入通用镜像。 |

## 12. 拓扑选项参考

### A：简单起步

- 一台 VPS：Caddy + Storefront + Medusa API + Worker + PostgreSQL + Redis。
- R2 存图片（私有桶存备份）；Resend 外部发送；GHCR 发布镜像。
- 优点：网络链路短，组件少，部署和排错较简单。缺点：单机故障面大，数据库备份/恢复完全由运营方承担。当前 `infra/production/compose.yaml` 接近此形态。

### B：分离平台

- VPS：Medusa API + Worker。
- Supabase/其他托管 Postgres：订单与业务数据；Upstash/其他托管 Redis：Medusa Redis 模块。
- Vercel/Netlify/Cloudflare/其他 Node 托管：Storefront；R2、Resend 外部服务。
- 优点：前端和数据库独立管理、VPS 可小一些。缺点：网络延迟和服务商故障面增加，跨服务配置/安全/恢复更复杂。Free 档通常带暂停、休眠、资源或商用限制，需逐条验证。

哪种更便宜取决于实际 VPS 价格、托管服务套餐、流量和恢复需求。A 往往是低规模时最简；B 不应只因各家页面出现“Free”就视为零成本生产架构。优先按商用资格、可恢复性和实际区域网络筛选，再比较月费。

## 13. 后续架构决策输入

下列内容用于未来扩展/多站或迁移决策，不阻止当前已选定的 or-osaka 单机试运行；正式上线仍按第 6 节待验收项执行：

1. VPS 提供商、规格、区域、系统、网络/防火墙和 SSH 访问方式。
2. Storefront 选择平台与计划，尤其确认商业使用资格和超限行为。
3. PostgreSQL/Redis 计划、区域、连接方式、备份/RPO/RTO要求和月预算。
4. 首发支付是否接受 Manual Pay later，还是要求 Stripe 在线支付。
5. Storefront/API 域名与 DNS 管理方；确认前不猜 IP/记录、不切 DNS。
6. 邮件发件域、图片公开访问策略及备份存储策略。
7. 首发预期站点数、订单量、图片量、访问峰值和告警负责人。

## 参考

- 项目生产 Compose：`infra/production/compose.yaml`
- 项目生产配置样例：`infra/production/.env.example`
- 拓扑 A/B 选型对比：`docs/production-topology-options.md`
- 拓扑 B 免费档风险：`docs/free-tier-topology-b-assessment.md`
- 拓扑 B 实施清单：`docs/topology-b-implementation-checklist.md`
- Supabase 免费档评估及官方链接：`docs/free-tier-topology-b-assessment.md`
- Medusa 官方部署与模块文档：按项目当前 Medusa v2.23.0 版本核对其部署方式、Redis 模块和支付/通知 provider 行为。
