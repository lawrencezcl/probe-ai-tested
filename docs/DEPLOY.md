# 部署手册（Cloudflare）

> 当前状态：代码已推送到 https://github.com/lawrencezcl/probe-ai-tested ，本地测试全绿。
> 唯一阻塞：Cloudflare API Token 无效（`cfk_...` 被 API 判定 Invalid API Token，已用 4 种方式验证）。

## 一、生成有效 API Token（2 分钟）

1. 登录 https://dash.cloudflare.com/profile/api-tokens
2. **Create Token → Custom Token**，命名为 `probe-deploy`
3. 权限（Account 级）：
   - Workers Scripts → Edit
   - D1 → Edit
   - Workers R2 Storage → Edit
   - Account Settings → Read（whoami 需要）
4. Continue → Create Token → **复制 token**（只显示一次）

## 二、部署命令（按序执行）

```bash
cd probe
export CLOUDFLARE_API_TOKEN=<新token>

# 1. 创建资源
pnpm exec wrangler d1 create probe-db
#    把返回的 database_id 填进 wrangler.toml 的 database_id 字段
pnpm exec wrangler r2 bucket create probe-assets

# 2. 建表
pnpm exec wrangler d1 migrations apply probe-db --remote

# 3. 注入密钥（3 个 secret）
pnpm exec wrangler secret put GITHUB_TOKEN     # GitHub PAT（可选，建议配置避免限流）
pnpm exec wrangler secret put ADMIN_TOKEN      # 管理看板 token，随机强串
pnpm exec wrangler secret put METRICS_WEBHOOK_URL  # 可选：告警 webhook

# 4. 修改 wrangler.toml 的 SITE_URL 为 workers.dev 域名（部署后确认）

# 5. 部署
pnpm exec wrangler deploy

# 6. 上线冒烟
curl https://<your-worker>.workers.dev/healthz
curl -X POST https://<your-worker>.workers.dev/admin/run-pipeline \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
# 预期：scout→planner→pipeline→site 全链路，errors 为空数组
curl https://<your-worker>.workers.dev/api/v1/leaderboard
```

## 三、上线后验证清单

- [ ] `/healthz` 返回 `{ok:true}`
- [ ] `/admin/run-pipeline` 全链路零 error
- [ ] `/`（首页）、`/methodology`、`/about`、`/collections` 200
- [ ] `/api/v1/leaderboard` 有 items 且 verdict 标注正确
- [ ] `/rss.xml` `/sitemap.xml` `/llms.txt` `/robots.txt` 200
- [ ] `/admin/metrics` 带 token 200、无 token 401
- [ ] Cron 已注册（wrangler.toml triggers）：Scout 每小时 :07
- [ ] 熔断可用：`/admin/kill` → run-pipeline 返回 0 新候选 → `/admin/unkill` 恢复

## 四、回滚

```bash
pnpm exec wrangler deployments list     # 查历史版本
pnpm exec wrangler rollback             # 回滚上一版本
```

## 五、已知限制（如实声明）

1. **无 Docker 沙箱**：Workers 环境无法执行仓库代码，实测口径 = 静态分析 + 在线验证，
   verdict 为 `partially_verified`/`static_review`（方法论页已公开声明）。
   需要 `verified` 口径时需迁移到 VPS + Docker runner（PRD 14.2 预留的方案）。
2. **LLM 增强未启用**：内容由模板引擎生成（PRD 方案 A 骨架）。配置 `LLM_BASE_URL/LLM_API_KEY/LLM_MODEL`
   后可在 writer 中接入（接口已预留）。
3. **平台发布**：仅自有站全自动；B 站/抖音/小红书等无个人 API → manual_required 发布包（设计内状态）。
