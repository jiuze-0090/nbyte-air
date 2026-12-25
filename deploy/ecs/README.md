# 官网迁移阿里云 ECS + 企业备案 · 执行说明

> 依据：`C:\Users\Jiuze\Desktop\官网-迁移阿里云与备案衔接任务.md`（栈师分发）+
> `C:\Users\Jiuze\Desktop\nbyteair.com-企业备案操作指南.html`
> 本目录为官网会话产出的**技术准备件**，不碰线上、不触发关站。
> 生成：2026-11-30
>
> **状态更新（2026-12-25）**：备案已通过（鲁ICP备2026009802号-3），解析已恢复，
> A1-A4 全部闭环。**正式执行手册见本目录 `RUNBOOK.md`**（实测通道、阶段分工、
> DNS 切流细节、news 子域待拍板项）。本 README 保留决策记录与背景。
> 注：publish.sh 已由 rsync 改为 tar-over-ssh（本机 Git Bash 无 rsync）。

---

## 0. 决策记录（已定，不再翻案）

| 决策 | 结论 | 理由 |
|---|---|---|
| D-1 备案期是否关站 | **全停解析**（2026-12-13 最终订正，推翻 12-07「不关站」假设）：阿里云备案平台明确提示山东管局核查「已备案未接入」要求暂停解析，提交前已删 Cloudflare 4 条 CNAME（裸域/www/lab/news，保留 edgeonereclaim TXT，备份已导出）。备案通过前不恢复解析、不切 ECS | 实测平台红字提示，以平台为准；恢复方式：Cloudflare DNS 导入备份 |
| D-2 lab 是否随迁 | **随迁**，同 ECS 加 server 块 | 用户定：成本极低，消除接入一致性核查歧义 |
| D-3 备案通道 | **阿里云 ECS 一条龙**，不用 EdgeOne | 腾讯云可备案资源不含 EdgeOne；EdgeOne 大陆加速反以备案为前提，顺序不能倒 |
| 备案账号 | **用现有企业实名账号**（截图确认主体=山东新字节航空科技有限公司） | 该账号若从未备过案，可直接用；一个账号一个备案主体，个人站 jiuze.me 在腾讯云不冲突 |
| ECS 资格 | ✅ 满足 | 华北2 北京、包年包月、到期 2027-11-11（>3 个月）、公网 IP 123.57.239.20、运行中 |

---

## 1. 现状核实（2026-11-30 实测）

| 项 | 状态 |
|---|---|
| 官网 | Cloudflare Pages，`Server: cloudflare` |
| 实验室 | EdgeOne Pages，`Server: edgeone makers` |
| ECS 80/443 | **空闲**（直连无服务），可直接给官网用，不影响 n8n/1Panel/RSSHub（在 5678/10158/1200） |
| 官网 HEAD | `6fca5c7`（T3 落地页 + Worker 留档） |
| 留资后端 | SCF `nbyte-lead-handler-v2`，URL 含 `cndmzvtany`，CORS 默认只放 `https://www.nbyteair.com`（域名不变，不用改） |
| 域名实名 | 据用户截图账号为企业主体，**域名持有者是否已过户到公司未确认** |

---

## 2. 必须先纠正的分发文档错误

文档 B1 写「SPA history fallback（`try_files $uri /index.html`）」——**这是错的，照做会重新引入软 404**：

- 官网是**单页站、无路由库**：首页用 `#courses` 这类 hash 锚点（不发到服务器），落地页是独立静态 HTML。
- 实验室 52 页**全部预渲染**成静态 HTML，T1 刚用 Edge Function 修掉软 404。

两边所有真实 URL 都有对应静态文件，不存在路径必须真 404。本目录的 `nbyteair.conf` 已按 `try_files $uri $uri/ =404` 写，不要改回 SPA fallback。

---

## 3. 阶段 A：你手工操作（我做不了，先启动）

按顺序，前两项是关键路径：

| # | 任务 | 状态 |
|---|---|---|
| A1 | 域名过户（个人 → 山东新字节航空科技有限公司） | ❌ 未发起，**第一优先** |
| A2 | 独立企业备案阿里云账号 | ✅ 已有企业实名账号，确认未备过其它主体即可直接用 |
| A3 | ECS 备案资格 | ✅ 已确认满足 |
| A4 | 备案材料（营业执照、法人/负责人身份证、实名手机号、企业邮箱、核验照、网站名称） | ❓ 待你确认齐备 |

**网站名称建议**：`山东新字节航空科技有限公司官网`（避 "培训/教育"，"航空" 可能触发前置审批问询，备好口径：仅无人机培训机构官网展示，不从事航空运输）。

---

## 4. 阶段 B：技术准备件（本目录，已写好，不碰线上）

| 文件 | 作用 |
|---|---|
| `nbyteair.conf` | Nginx 配置：三 server 块（www / lab / 裸域跳转），真 404，静态资源缓存，证书位 |
| `publish.sh` | 发布脚本：本地 `npm run build` 后把 dist 同步到 ECS，自动生成带 noindex 的 `_404.html`，原子切换 |
| `DNS变更清单.md` | 当前解析记录、备案通过后要改的值、执行顺序、回滚方法 |

### 4.1 ECS 初次准备（一次性，备案期即可做，不影响线上）

在 ECS 上（用 1Panel 终端或 SSH）：

```bash
# 安装 nginx（若 1Panel 自带 OpenResty，改用其 conf.d 目录，勿重复占用 80）
sudo yum install -y nginx || echo "已有 nginx/OpenResty"

sudo mkdir -p /srv/www/nbyteair /srv/www/lab
sudo chown -R $(whoami):$(whoami) /srv/www

# 放配置
sudo cp nbyteair.conf /etc/nginx/conf.d/nbyteair.conf
sudo nginx -t           # 必须通过
sudo systemctl reload nginx
```

> ⚠️ 证书路径 `/etc/letsencrypt/live/...` 在 certbot 签发前不存在，`nginx -t` 会报找不到证书。
> 解决：签发前先注释掉 443 server 块，只留 80；或先跳过 `nginx -t`，等证书就绪再启用完整配置。

### 4.2 证书时序（关键，别搞反）

**备案通过 + DNS 切到 ECS 之后**才能签证书（certbot HTTP-01 要验证域名确实指向本机）：

```bash
sudo certbot --nginx -d www.nbyteair.com -d lab.nbyteair.com --agree-tos -m 你的企业邮箱
sudo certbot renew --dry-run   # 验证自动续期
```

### 4.3 发布站点

```bash
# 官网（本地官网仓库根目录）
npm run build
ECS_HOST=123.57.239.20 ECS_USER=root SSH_KEY=~/.ssh/nbyteair_ed25519 \
  bash deploy/ecs/publish.sh www

# 实验室（官网仓库根目录执行即可，脚本会找实验室 dist）
ECS_HOST=123.57.239.20 ECS_USER=root SSH_KEY=~/.ssh/nbyteair_ed25519 \
  bash deploy/ecs/publish.sh lab
```

**前置**：SSH 公钥已加到 ECS 的 `authorized_keys`（不硬编码密码）。

### 4.4 本机 hosts 自测（切 DNS 前必做）

不切流量，用自己的电脑改 hosts 指向 ECS IP 验证：

```
123.57.239.20  www.nbyteair.com
123.57.239.20  lab.nbyteair.com
123.57.239.20  nbyteair.com
```

验证清单：

- 三域名页面正常、静态资源 200
- 官网落地页 `/weifang-uav-training/` 正常
- 实验室抽 3 个静态页正常
- **随机不存在路径返回真 404**（不是软 404）

---

## 5. 阶段 C：备案提交（你手工）

顺序：企业账号登录 beian.aliyun.com → 首次备案 → 填主体/网站信息 → 传材料 + 人脸核验 → 阿里云初审（接回访电话）→ 工信部短信 24 小时内核验 → 山东管局审核 7–20 工作日。

**提交前全停解析**（2026-12-13 最终订正，山东要求）：Cloudflare 删除裸域/www/lab/news 解析，备案通过后导入备份恢复；详见 D-1 决策行。

---

## 6. 阶段 D：备案通过后收尾

| # | 任务 | 说明 |
|---|---|---|
| D1 | 网站底部挂备案号 | 主页底部 + 链接 beian.miit.gov.cn。官网 `Footer.tsx` 的 `ICP_NUMBER` 常量填值即自动显示 |
| D2 | 30 日内公安联网备案 | beian.mps.gov.cn |
| D3 | 切 DNS | 按 `DNS变更清单.md` 执行，TTL 已提前调低 |
| D3.5 | 重新开始搜索优化 | **百度提交抓取推迟到此时**：落地页 URL + sitemap 更新提交，重跑 PC/移动抓取诊断 |
| D4 | 解锁微信生态 | 小程序业务域名、公众号网页授权域名配置 |
| D5 | 台账回写 | 待办台账登记完成状态，README 记录新部署方式 |

---

## 7. 上线风险与回滚

| 风险 | 应对 |
|---|---|
| ECS 是生产服务器，跑着 n8n/1Panel/RSSHub | 已确认 80/443 空闲；配置只碰这三个端口，不动 5678/10158/1200 |
| 迁移后软 404 复活 | 配置用 `=404` 不用 SPA fallback；hosts 自测必测随机路径 |
| 证书签不下来 | 只可能在 DNS 未切或 80 被占时发生；按 4.2 时序走 |
| 发布覆盖出错 | `publish.sh` 用 `.next` 临时目录 + 原子切换，保留 `.old` 可秒回滚 |
| DNS 切换后留资表单挂了 | B5 回归：表单 → SCF → 云库 saved:true → 企微推送；失败就按 DNS 清单回滚 |
| 备案被驳回（"航空"前置审批） | 网站名称改中性名重报；前置审批选"以上都不涉及"，备好解释口径 |

**回滚动作**：DNS 记录改回 `DNS变更清单.md` 第一张表的当前值（TTL 600，10 分钟内生效）；ECS 上 `publish.sh` 输出里有 `mv .old` 回滚命令。
