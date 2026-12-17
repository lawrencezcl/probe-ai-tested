# Probe — 开源项目 AI 实测站

> AI 替你把开源项目跑一遍：发现 GitHub 热点 → 静态安全扫描 → 在线实测 → 事实门禁 → 多平台发布 → 指标回收。
> 每条结论绑定证据哈希，未跑通不标注「实测通过」。

## 架构（Cloudflare Workers 原生）

- **Runtime**: Cloudflare Workers（Hono）
- **DB**: D1（SQLite）· **对象存储**: R2（证据包/发布包）
- **调度**: Cron Triggers（Scout 每小时 / Planner 每日 08:00 / 日报 08:35 / 周报周一 09:00）
- **部署**: wrangler deploy

## 能力边界（如实声明）

本系统运行于 Cloudflare Workers，**无 Docker 沙箱**，永不执行仓库代码。「实测」口径 =
**静态分析（package.json/Dockerfile/README 规则扫描）+ 在线验证（API 可达性、文档完整性、构建配置解析）**，
verdict 主口径 `partially_verified` / `static_review`，站点方法论页公开此边界。

## 快速开始

```bash
pnpm install
cp .env.example .env          # 填 GITHUB_TOKEN（可选，匿名也可跑）
pnpm test                     # 单元测试（26 用例）
pnpm e2e                      # 全链路冒烟（wrangler dev + 真实 GitHub 数据）
```

## 部署

```bash
pnpm exec wrangler d1 create probe-db          # 填 database_id 进 wrangler.toml
pnpm exec wrangler r2 bucket create probe-assets
pnpm exec wrangler d1 migrations apply probe-db --remote
pnpm exec wrangler secret put GITHUB_TOKEN
pnpm exec wrangler secret put ADMIN_TOKEN
pnpm exec wrangler deploy
curl https://<your-worker>.workers.dev/admin/run-pipeline -X POST -H "Authorization: Bearer <ADMIN_TOKEN>"
```

## API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/v1/leaderboard?period=day\|week` | 实测榜单 |
| GET | `/api/v1/repos/{owner}/{name}` | 项目实测详情（claims + evidence） |
| GET | `/api/v1/collections` · `/api/v1/collections/{slug}` | 常青清单 |
| GET | `/rss.xml` · `/feed.json` · `/llms.txt` · `/sitemap.xml` | 订阅与抓取 |
| GET | `/healthz` | 健康检查 |
| POST | `/admin/run-pipeline` | 手动触发全链路（需 Bearer ADMIN_TOKEN） |
| GET | `/admin/metrics` · `/admin/kill` · `/admin/unkill` | 看板 / 熔断 |

## 术语（verdict）

`partially_verified` 静态+在线验证通过 · `static_review` 仅静态 · `build_failed` 实测失败如实记录 ·
`untestable` 无法实测 · `unsafe` 安全风险（绝不提供教程）

## 安全红线

- 恶意特征（curl\|sh、反向 shell、元数据探测、挖矿）命中 → `unsafe`，零执行
- FactGate：数字必须与证据精确匹配，AI 标识强制，禁用词过滤，篡改必拒
- 发布幂等：sha256(content+version+platform+variant)，无 API 平台 → manual_required 发布包
