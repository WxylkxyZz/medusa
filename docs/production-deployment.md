# 生产部署：首站 Nivo

这是一套单机 Compose 部署，不是高可用方案。首站域名为 `nivo.cc.cd`（Storefront）、`api.nivo.cc.cd`（Medusa API 与 `/app` Admin）和 `assets.nivo.cc.cd`（R2 商品媒体）。截至 2026-12-25 晚 Emily 报告基础页面/health 已返回 200；本轮没有远程复核，也不代表正式营业或所有公网链路已验收。Stripe、客户账户和搜索不属于本轮。

## 上线前置条件

- 一台装好 Docker Engine、Compose v2 与 Node.js 24、与发布镜像架构匹配的 Linux 主机；开放公网 TCP 80/443，数据库、Redis、应用端口不对公网开放。确认磁盘空间、时钟和服务器访问权限。
- 可以管理上述 Cloudflare DNS 记录。若启用代理，验证源站证书后使用 Full (strict)；不要启用 Flexible。保留现有首页，先验证 API 域名和目标 Storefront，最后才切正式入口。不要将 Medusa `/store` API 混入同域 Storefront `/store` 页面。
- GHCR 后端与店面包在组织/账户侧设置为私有，并授予对应仓库的发布访问权限。部署端单独使用获授权的只读凭证登录 GHCR；不把凭证写入 Compose、应用环境或镜像。不在命令行参数、终端日志或工单粘贴实际凭证。
- Cloudflare R2 商品媒体桶与私有备份桶分离，两个桶使用不同的桶级凭证。媒体桶只经 `assets.nivo.cc.cd` 提供公开读，使用自定义域名，不启用 `r2.dev` 作为生产地址。`R2_ENDPOINT` 是后端 S3 API 地址；`R2_FILE_URL` 是店面可用的 HTTPS 读取地址，两者不可混用。
- 当前三桶核对：`medusa-media` 是 Backend S3 file provider 的商品图桶；`medusa-backup` 是当前 Osaka 备份模板和 `R2_BACKUP_BUCKET` 目标的私有数据库备份桶；`medusa-store` 只出现在历史 Instabox 备份记录（`acceptance-20261222/`），没有当前 Compose/env/script 的专用变量，不能据此推断其当前用途或授权。三个桶不得因名字相似互换。
- 准备好站点自有 seed（或按下述 Admin 步骤配置）、Resend 发件域名和测试收件箱。30 分钟计时从主机、DNS、私有镜像权限、R2 和 seed 已准备好开始；记录从拉取镜像到 HTTPS 店面可访问、Admin 可登录、目录可查询的实测耗时。

## 发布候选镜像

在默认分支运行 `Release backend candidate`，输入当前 Medusa 版本的正整数序号和 `BUILD_CANDIDATE`。工作流从锁文件和依赖声明校验版本，拒绝已存在的候选标签，并输出标签、源提交、镜像 digest 和候选清单。Instabox 验收使用私有 GHCR 包 `ghcr.io/wxylkxyzz/medusa-backend-private` 与 `ghcr.io/wxylkxyzz/medusa-storefront-private`。当前后端候选 `2.23.0-1` 不含 `b4fa35b` 的空库国家关联修复。下一候选 `2.23.0-2` 应从 `b4fa35b` 或其后继提交发布，先跑质量门禁并确认 digest。下一候选序号为 `2`，对应 tag `2.23.0-2`，workflow 输出的最终 digest 和 manifest 为部署依据。不要手工重写版本标签。Storefront 独立发布，生产配置按批准的私有包 digest 固定。

验收后运行 `Promote backend latest`，提供验收记录引用、候选标签、对应 digest 和 `PROMOTE_LATEST`。它只移动 `latest`，不重建。部署文件仍使用 `name@sha256:...`，不能改为 `latest`。首次发布应另从未登录的环境核对匿名拉取失败，防止把已有公开包误当私有包。

## 环境变量

生产应用唯一模板为 `infra/production/.env.example`，VPS 复制为被 Git 忽略的 `infra/production/.env`。应用 env 与备份 env 均设 `medusa:medusa`、权限 `0600`，仅受控部署账户和 medusa 服务用户可读。Emily 在 VPS 本地生成并填写 `POSTGRES_PASSWORD`、`JWT_SECRET`、`COOKIE_SECRET`；GHCR PAT 与备份 R2 token 不进入应用 env。环境变量采用大写下划线命名；`NEXT_PUBLIC_*` 仅用于 Storefront 公开配置。Compose 的必填值使用 `${VAR:?}` fail-fast，RESEND 一对可选值为空则关闭邮件；publishable key backend-only 阶段可空，启动 Storefront 前必须校验非空。

| 变量 | 要求及默认值 |
| --- | --- |
| `BACKEND_IMAGE` / `STOREFRONT_IMAGE` | 必填，后端及店面镜像的完整 digest 引用 |
| `STOREFRONT_DOMAIN` / `API_DOMAIN` | 必填，不同的 bare hostname；正式站分别为 `nivo.cc.cd`、`api.nivo.cc.cd` |
| `POSTGRES_DB` / `POSTGRES_USER` / `POSTGRES_PASSWORD` | 必填；模板示例库名、用户名为 `medusa`；密码需 URL 安全，Compose 由这些值生成 `DATABASE_URL` |
| `JWT_SECRET` / `COOKIE_SECRET` | 必填，不得相同，不设默认。轮换会影响已有会话 |
| `R2_ENDPOINT` / `R2_FILE_URL` / `R2_FILE_BUCKET` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | 必填；媒体桶配置，正式读取地址 `https://assets.nivo.cc.cd` |
| `R2_REGION` | 可选，默认 `auto` |
| `RESEND_API_KEY` / `RESEND_FROM_EMAIL` | 成对设置；无值时不真实发送，正式订单通知验收时必填 |
| `RESEND_API_URL` | 可选，默认使用 Resend；只在测试兼容收件箱时覆盖 |
| `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY` | Backend-only 阶段可留空；启动店面前填入对应渠道的 publishable key |
| `NEXT_PUBLIC_DEFAULT_REGION` / `MEDUSA_SALES_CHANNEL_ID` | 默认 `us`；按实际国家改，key 关联多个渠道时明确提供渠道 ID |
| `CADDY_MAX_REQUEST_BODY` | 默认 `12MB`，覆盖 multipart 总量；单文件还受应用上传限制 |

`REDIS_URL`、外部站点 URL、CORS 和内部 Store API 地址由 Compose 根据服务名和域名配置。Stripe 尚未接入，不需要配置 Stripe 密钥。验证 env 时使用 `--render` / `config --quiet`，不要输出完整解析配置（它包含密钥）。

统一校验命令：应用 env 使用 `node infra/production/validate-config.mjs infra/production/.env`；准备启动 Storefront 时追加 `--with-storefront`。备份 env 使用 `node infra/production/validate-config.mjs --backup-env /etc/medusa/postgres-backup.env --app-env infra/production/.env`，检查必填值、格式以及备份桶/token 与媒体配置不重用；校验不打印秘密。Compose 只运行 `config --quiet`。

备份使用独立的 `/etc/medusa/postgres-backup.env`，变量为 `R2_BACKUP_ENDPOINT`、`R2_BACKUP_BUCKET`、`R2_BACKUP_ACCESS_KEY_ID`、`R2_BACKUP_SECRET_ACCESS_KEY`（必填），`R2_BACKUP_REGION=auto`、`R2_BACKUP_PREFIX=postgres/`、`PRODUCTION_COMPOSE_PROJECT=b2c-medusa-production`（可选），以及 `RESTORE_DRILL_POSTGRES_IMAGE`、`RESTORE_DRILL_MIN_TABLES`；详细契约见 [备份说明](../infra/production/backup/README.md)。备份 R2 凭证只需该私有桶的 list/get/put，不需要写进应用 `.env`。

## 首次部署步骤

从仓库根目录执行。运行 `pull` 前先用部署账户完成 `docker login ghcr.io --password-stdin`，由凭证管理器把只读令牌送入 stdin。

```bash
node infra/production/validate-config.mjs infra/production/.env
compose_prod() {
  docker compose --env-file infra/production/.env -f infra/production/compose.yaml "$@"
}
compose_prod pull
compose_prod up -d postgres redis migrate backend-server backend-worker caddy
compose_prod ps -a
```

确认 `migrate` 成功退出、`backend-server` 健康。使用 Admin 初始化流程时，确认 API 域名 HTTPS 已可用后邀请首位 Admin，再按下一节在 Admin 中配置站点。使用 seed 流程时跳过这里的邀请命令，先运行 seed 并检查 Region、渠道和支付关联，再邀请首位 Admin。两种流程完成站点基础配置后，在 `.env` 中填写 publishable key，执行 `node infra/production/validate-config.mjs infra/production/.env --with-storefront`，再用 `compose.yaml` 与 `compose.storefront.yaml` 两个文件执行 `up -d storefront`。

```bash
compose_prod exec -w /app/apps/backend backend-server \
  npx --no-install medusa user --invite --email ops@example.com
```
从浏览器或独立客户端验收 HTTPS 店面、`/store` 和 Admin 入口，不把健康检查成功等同于可下单。正式入口还指向旧站时，先用专用验收域名和对应 env 进行演练，再安排切换。

## 站点初始化

空库执行 `migrate` 只建立 Medusa schema，不会自动生成站点的 Store、货币、国家、Region、销售渠道、publishable API key、库存地点、配送选项、价格或商品。生产镜像不包含本地 `bootstrap-local` fixture，因此不能用 `bootstrap-local` 初始化生产库。选择以下一种受控流程。

- **Admin 初始化**：先通过 Medusa CLI 邀请并创建首位 Admin，再在 Admin 设置 Store、货币、国家和 Region、销售渠道及 publishable API key，并关联实际库存地点、配送选项、价格和产品。Manual 支付 `pp_system_default` 必须关联到目标 Region，Storefront 默认国家与 Region 国家匹配。
- **部署方 seed 初始化**：先准备只读挂载的 `site-seed/index.cjs`，通过下述 Compose `run` 命令执行。seed 负责按需创建首站必需的 Store、货币、国家、Region、销售渠道及 `pp_system_default` 关联，再通过 CLI 邀请首位 Admin 或由 seed 明确创建受控管理员。之后在 Admin 或 seed 中配置实际库存、配送、价格和商品。

不能在空库中先要求 Admin 配好 Region 再运行负责创建 Region 的 seed。选择 seed 时先 seed，再邀请 Admin。选择纯 Admin 流程时由 Admin 直接完成所有站点基础配置。

若由部署方自动初始化，提供只读挂载的 `site-seed/index.cjs`，由后端镜像中的 `bootstrap:site` 手工执行。该文件是**受信任、经审核的部署代码**，以服务身份加载，不能从不可信地址动态下载。入口示例：

```js
module.exports = async ({ container }) => {
  // 通过 container 查询实际现状，再按部署方定义创建缺失记录。
}
```

seed 用稳定标识按需创建；关联先检查后写入。不覆盖现有商品、价格、库存、用户或支付配置，不输出凭证。执行完记录实际结果，再执行一次验证不重复。后续发布不自动执行 seed。部署脚本可以挂载其私有数据目录，但不要把 seed 或数据打进镜像。

```bash
test -f "$PWD/infra/production/site-seed/index.cjs"
compose_prod run --rm --no-deps \
  --volume "$PWD/infra/production/site-seed:/app/apps/backend/site-seed:ro" \
  backend-server npm run bootstrap:site --workspace=@b2c/backend
```

此命令使用 Compose 中 `backend-server` 的生产环境变量和同一 Backend digest，并覆盖该服务默认的 `medusa start` 命令。运行前须确认 `migrate` 已成功；`--no-deps` 保证 seed 不会意外重启依赖。若 Compose 文件从其他目录调用，seed 挂载源路径仍相对于执行命令的当前目录，应使用绝对路径。

## 备份与恢复演练

在 [独立备份配置](../infra/production/backup/README.md) 中设置私有 R2 桶及 `postgres/` 前缀的 30 天过期规则；按文档安装每日 timer，并为失败或最近成功备份超过 24 小时配置告警。每日备份的 RPO 目标是 24 小时，不保证失败时仍能达到。上线和升级前额外完成一次 `pg_dump`。

systemd 备份服务以 `medusa` 用户运行；应用 env 和独立备份 env 都采用 `medusa:medusa`、权限 `0600`，不授予 group/world 读取。恢复服务不读取生产 Compose env，只需要 `/etc/medusa/postgres-backup.env` 和 Docker 访问。

`production-postgres-restore-drill.sh` 校验远端备份及校验文件，恢复到无网络的独立临时 PostgreSQL。它不使用 Compose 项目或连接 production Compose 网络；`PRODUCTION_COMPOSE_PROJECT` 仅用于 backup 脚本定位生产 `postgres` 服务。默认表数验证只证明可恢复；验收另外在隔离站点副本上核对实际商品、订单及关联，并记录恢复时间。数据库备份不包含 R2 商品图片对象；媒体桶另配保留和恢复策略。

## 升级与回滚

1. 对齐后端 Medusa 依赖与锁文件；检查官方变更，跑 lint、typecheck、build 与 Backend ≥42 / Storefront ≥265 / Playwright ≥6 的回归。当前离线测试数为 42/265；Playwright 6 项为此前真实本地通过基线，涉及源码变更时需在候选环境重跑。
2. 发布不可覆盖的版本候选，记录 Git 提交与 GHCR digest；在干净环境用 digest 验证镜像，并在非空站点副本上演练升级。后端、Worker、迁移使用同一 digest。
3. 逐站串行发布。进入维护窗口，暂停写流量和 Worker，完成升级前备份后再运行一次性迁移。迁移成功才启动新版 Server 和 Worker；核对健康、Admin、店面、订单和 Worker 事件后恢复流量。单机不承诺无停机。
4. **旧镜像不会回滚数据库。** 只有已验证 schema 兼容时才能单独回退镜像。否则暂停写入，把升级前的备份恢复到独立库，验证后显式切换连接，并用旧 digest 启动。逐笔对账快照之后的订单、线下收款、邮件和媒体变更；不盲目重放或覆盖原库。

升级重点：`apps/backend/medusa-config.ts` 的官方模块 wiring；自研 Resend provider、通知模板与订阅器；站点 bootstrap 与部署方 seed；Admin 上传路由与 Medusa multipart middleware/路由优先级；Storefront 的 Store API、购物车与订单确认层；Caddy、镜像和备份脚本。

## 首站验收记录

截至 2026-12-25 晚的 Emily 报告状态：or-osaka 单机基础部署完成、Admin 已创建、US/USD Region（国家 `us`）与 Manual `pp_system_default` 已初始化、publishable key 已写入 VPS env，Storefront/Backend/Postgres/Redis 报告为 healthy，`nivo.cc.cd`、API health 和 Admin 报告 HTTP 200。此状态为**试运行/验收阶段**，不是正式上线营业；本轮未连接主机独立复核。真实订单链、媒体、邮件、自动备份/恢复和资源容量仍按下表及下方待办验收。

| 项目 | 通过条件 |
| --- | --- |
| 初次部署 | 干净环境从私有 GHCR 拉取指定 digest，配置空卷，记录 HTTPS 店面、Admin、目录就绪时间 |
| 应用回归 | 真站访客完成 Manual 下单，Admin 能处理订单，Worker 投递测试通知 |
| 媒体 | Admin 登录 → multipart 上传 → 保存商品 → 刷新 Admin → Storefront 看到图片 → 解除引用并删除；复核桶中的实际对象和 CDN 缓存 |
| 上传负例 | 验证伪装扩展名、超限和未登录；查看可读报错并确认桶无新增对象 |
| 备份恢复 | 从私有 R2 下载后恢复到独立实例，成功启动/查询并核对代表性商品和订单；记录备份时间、恢复用时与实际数据损失窗口 |
| 发布维护 | 非空站点副本成功迁移，验证回滚手册，最后才考虑推进默认镜像标签 |

商品图片 multipart 接口只接受 JPEG、PNG、WebP；声明类型、扩展名和文件签名必须一致。每文件 5 MiB、每请求最多 4 张，并受 Caddy 总请求上限约束，大批量分次上传。这是商品图入口的防护，不等同于完整图像解码或其他入口（例如预签名直传）的媒体策略。

## Instabox 历史隔离验收记录（2026-12-22）

以下仅是旧演练机 Instabox 的历史证据，不代表 2026-12-25 的 or-osaka 当前状态；如有冲突，以新的当前状态记录和后续实际验收记录为准。

当时在 Instabox 隔离部署验收：

- 私有 GHCR 包 `ghcr.io/wxylkxyzz/medusa-backend-private` 与 `ghcr.io/wxylkxyzz/medusa-storefront-private` 按 digest 拉取成功。原公开包保留，候选 `latest` 未推进。
- 空库迁移成功，API `/health`、Admin `/app`、Storefront `/store` 经 Caddy 主机回环 HTTP 返回 200。此项不证明公网 HTTPS、公开 Admin 或域名可访问。
- Admin 上传真实 R2 成功，商品关联、Admin 刷新回显和 Storefront SSR 输出图片 URL 通过；未登录为 401，伪装图片为 400。`assets.nivo.cc.cd` 未解析，因此未验收公开媒体域名和浏览器实际图片加载。
- 数据库备份上传至私有 `medusa-store` 桶的 `acceptance-20261222/` 前缀，通过校验后在 `--network none` 独立 PostgreSQL 容器恢复成功，检测到 151 张用户表。尚未核对恢复后商品、订单和关联。
- `b4fa35b` 修复了空库 bootstrap 对 US Region 国家关联的误判。全新空库首次及重复初始化都通过；Instabox 验收使用只读挂载注入此修复，已验收镜像并未包含该脚本。新候选需以 `b4fa35b` 或其后继提交构建。
- 离线质量结果已更新为 Backend **42**、Storefront **265**；Playwright **6/6** 为此前通过记录。最近空库修复的 Backend lint/typecheck 与 `git diff --check` 通过。

### 当时的剩余工作（历史记录）

- 将 `b4fa35b` 国家校验逻辑纳入正式通用 bootstrap/部署 seed，发布新后端候选，并用该镜像在全新空卷完成首次和重复初始化。
- `api.nivo.cc.cd` 和 `assets.nivo.cc.cd` 仍未解析。DNS 记录就绪后验证 Caddy 自动 HTTPS、Admin 登录、Storefront、R2 自定义媒体域名和浏览器真实图片加载。DNS 切换前不宣称公网 HTTPS 或正式域名验收通过。
- 验证两个私有包匿名拉取失败、授权 digest 拉取成功。隔离部署中授权拉取已经成功。
- 配置每日 systemd timer、R2 `postgres/` 前缀 30 天生命周期及失败/最近成功超过 24 小时告警。
- 在独立站点副本恢复并核对代表性商品、订单与关联，记录备份时间和恢复耗时。当前 151 张用户表的检查只证明结构可恢复。
- 用正式 seed、邮件配置完成首次上线流程和 30 分钟计时。当前空库模板尚未完成正式站点初始化、邮件投递和完整购物下单验收。
- 以非空站点副本验证升级、迁移失败处理和回滚。旧镜像只可在 schema 兼容时回退；已执行不兼容迁移时须恢复升级前备份到独立库、核验数据并显式切换，回滚后对账快照之后的订单、线下收款、邮件和媒体变更。不得把仅启动旧镜像描述为数据库回滚。

## Oracle Osaka 1 GiB constrained pilot profile

The current Oracle Osaka host is reported as 2 vCPU, 1 GiB RAM and 2 GiB swap. Do **not** apply arbitrary hard container limits: the previously sampled local Backend server, Worker and Storefront already use approximately 247 MiB, 227 MiB and 139 MiB respectively, before startup/traffic peaks. Tight limits on a 1 GiB host could cause repeatable OOM kills. Treat this machine only as a constrained low-traffic trial until real host measurements prove otherwise; prefer resizing to at least 2 GiB RAM before production orders. Swap is an OOM safety buffer, not extra reliable RAM.

Copy the canonical `infra/production/.env.example` to the ignored `infra/production/.env` on the host. It pins backend digest `sha256:b54e2a485957f31777bd02e2d90a20cab01ecf23a9d9980b164573e32fc67e3f` and storefront digest `sha256:0476478fe1a23483c10aa39bca45aaf7a7992d0050b90506220bbab8b9744d96`; deployment must verify the local RepoDigests after pull. Emily fills blank secrets directly on the VPS from her secure store. The application env uses only the `medusa-media` token and `R2_FILE_URL=https://assets.nivo.cc.cd`; do not put the backup token or GHCR PAT in it.

Protect env permissions and validate without printing rendered secrets:

```bash
sudo chown medusa:medusa /opt/medusa/infra/production/.env
sudo chmod 0600 /opt/medusa/infra/production/.env
sudo -u medusa test -r /opt/medusa/infra/production/.env
cd /opt/medusa
node infra/production/validate-config.mjs infra/production/.env
sudo -u medusa docker compose --project-name b2c-medusa-production \
  --env-file infra/production/.env -f infra/production/compose.yaml config --quiet
```

Log in to private GHCR with a read-only `read:packages` token delivered by a credential manager on stdin, then run:

```bash
sudo -u medusa /opt/medusa/scripts/production-deploy-osaka.sh
```

The script runs the Node env validator and `docker compose config --quiet`, pulls digest-pinned base-stack images, verifies the Backend RepoDigest, starts PostgreSQL/Redis and waits for both healthchecks, runs migrations and checks exit code 0, then starts Backend/Worker/Caddy and waits for Backend health. It intentionally does not start Storefront until site initialization and publishable-key setup are complete. Validate the app env with `--with-storefront`, then run:

```bash
sudo -u medusa docker compose --project-name b2c-medusa-production \
  --env-file /opt/medusa/infra/production/.env \
  -f /opt/medusa/infra/production/compose.yaml \
  -f /opt/medusa/infra/production/compose.storefront.yaml up -d storefront
```

Run `docker stats --no-stream`, `free -h`, `vmstat 1 60`, disk checks, and inspect kernel OOM logs during representative storefront/checkout/admin activity. If there is a container OOM, sustained swap-in/out, degraded checkout latency, or repeated restart, stop acceptance and resize RAM before retrying. Do not perform image builds on this host.

The existing backup scripts and systemd timers remain the source of truth. Install `infra/production/backup/backup.env.example` as `/etc/medusa/postgres-backup.env`, fill credentials locally using `medusa-backup-rw` scoped only to private bucket `medusa-backup`, and set owner `medusa:medusa`, mode `0600`. Muse must confirm the R2 bucket's `postgres/` lifecycle expiration is 30 days. Install and enable the existing daily backup timer and optional quarterly restore-drill timer following `infra/production/backup/README.md`. Run one manual backup and restore drill; inspect the journal and confirm checksum/object size. The backup script does not create lifecycle rules or failure notifications by itself, so monitoring must alert on a failed unit and a last successful backup older than 24 hours.

The backup script writes the custom-format dump and a `.sha256` sidecar under the `postgres/` key prefix in `medusa-backup`, verifies both remote object sizes, and never deletes remote objects. The R2 lifecycle rule must be configured separately on `medusa-backup` to expire that prefix after 30 days; the token needs only list/get/put and must not be shared with media. `medusa-store` has no active deployment variable or script target; its known use is the historical acceptance backup recorded above. Confirm its present owner/purpose separately before assigning it another role.

The Osaka env template uses `api.nivo.cc.cd`, `nivo.cc.cd`, `https://assets.nivo.cc.cd` and `medusa-media`. Do not invent DNS targets: use the confirmed VPS public IP for the two Caddy sites and the exact R2 Custom Domain record target supplied by Cloudflare for assets. DNS edits and R2 operations are Muse/Emily actions, not performed by these files.
