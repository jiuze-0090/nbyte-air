# DNS 变更清单（备案前不动，备案通过后执行）

> 当前 DNS 托管：Cloudflare（含 www / lab 等记录）
> 目标 ECS：阿里云北京，`123.57.239.20`（华北2，2027-11-11 到期）
> 原则：**备案通过前不切解析**。阶段 B4 只准备记录清单，不执行。

## 当前解析（2026-12-25 备案通过后恢复，实况以本表为准）

| 记录 | 类型 | 当前值 | 代理状态 | 备注 |
|---|---|---|---|---|
| `@` | CNAME | `nbyte-air.pages.dev` | Proxied（橙云） | 裸域→官网 |
| `www` | CNAME | `nbyte-air.pages.dev` | Proxied（橙云） | 官网主入口 |
| `lab` | CNAME | `lab.nbyteair.com.pages.dnsoe6.com` | DNS only（灰云） | EdgeOne Pages |
| `news` | CNAME | `newsnow-691.pages.dev` | Proxied（橙云） | 资讯站，处置待拍板（RUNBOOK §6） |

> 回滚备份：桌面 `nbyteair.com.txt`（12-13 导出，与本表一致）。

## 备案通过后要改成的记录

> 若决定 DNS 一并迁到阿里云云解析（推荐：域名和解析同平台，备案/接入一致性最干净），
> 需先在阿里云添加 nbyteair.com 主域到云解析，再按下面改。

| 记录 | 类型 | 目标值 | TTL | 备注 |
|---|---|---|---|---|
| `@` (nbyteair.com) | A | `123.57.239.20` | 600（切换前先调低） | 裸域，Nginx 301 到 www |
| `www` | A | `123.57.239.20` | 600 | 官网主入口 |
| `lab` | A | `123.57.239.20` | 600 | D-2 随迁，原 CNAME 删除 |

## 执行顺序（备案通过后）

1. **提前 1 天**：在 Cloudflare 把三条记录的 TTL 调到 600 秒（最低），让切换生效快。
2. **确认 ECS 已就绪**：三个 server 块配置好、证书已签、 publish.sh 已发布 dist、本机 hosts 测试全过。
3. **切解析**：
   - 若留在 Cloudflare 托管：直接在 CF DNS 里把三条记录改成上表值（CF 支持 A 记录指向任意 IP）。
   - 若迁阿里云云解析：先在阿里云添加主域 → 按上表加记录 → 最后在注册商处把 NS 改到阿里云（NS 切换生效慢，24–48h，建议单独安排窗口）。
4. **等 TTL 过期**（最多 10 分钟）后验证：
   ```bash
   nslookup www.nbyteair.com
   nslookup lab.nbyteair.com
   curl -sI https://www.nbyteair.com/ | grep -i '^server:'   # 期望 nginx
   ```
5. **回归测试**：走 B5 清单——官网表单 → SCF → 云库 saved:true → 企微收到推送。

## 不要动的东西

- **不要删 Cloudflare Pages 项目**：D-3 之后它降级为海外镜像/归档，B8 只解除域名绑定。
- **不要动腾讯云 SCF 函数**：留资后端不在 ECS 上，迁移不影响；CORS_ORIGINS 默认只放 `https://www.nbyteair.com`，域名没变，理论上不用改，但 B5 必须实测。
- **不要切 lab 的 EdgeOne 配置**：随迁后 lab 的 Edge Function 不再执行（404 由 Nginx 接管），但 EdgeOne 项目保留待 B8 清理。

## 回滚（切换后出问题）

把三条记录改回当前值（见第一张表）即可。因为 TTL 已调低，回滚也在 10 分钟内生效。
回滚后官网回到 Cloudflare Pages，lab 回到 EdgeOne，均需确认 404 修复仍在（T1 的 Edge Function 与官网 Worker 白名单都没删）。
