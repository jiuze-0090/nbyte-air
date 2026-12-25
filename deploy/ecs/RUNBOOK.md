# ECS 迁移执行手册（RUNBOOK）

> 版本：v1 · 2026-12-25 · 适用范围：nbyteair.com（官网 www）+ lab.nbyteair.com（实验室）
> 从 Cloudflare Pages / EdgeOne Pages 迁至阿里云北京 ECS（123.57.239.20，企业备案主体，
> 备案号 鲁ICP备2026009802号-3）。同步状态：官网会话已出稿，待执行。
> 背景决策与风险表见同目录 `README.md`（11-30 定稿，未变），本文只管**怎么执行**。

---

## 0. 通道实测结论（2026-12-25 23:30，本机直连）

| 探测项 | 结果 | 含义 |
|---|---|---|
| ECS :22 | 端口通（TCP 握手成功） | SSH 服务在跑，可作发布通道 |
| ECS :80 / :443 | **Connection refused**（非超时） | 阿里云安全组**已放行**，只是无服务监听 → 部署 nginx 后即开，不用再动安全组 |
| ECS :5678 (n8n) / :10158 (1Panel) | 通 | 现有服务不受影响 |
| 本机 Git Bash 工具 | 有 ssh/scp/tar/ssh-keygen，**无 rsync** | publish.sh 已改 tar-over-ssh |
| 现有密钥 `id_ed25519_inquiry_deploy` | 22 握手到 key exchange 后被拒 | **未授权**到这台 ECS，需补公钥 |

## 1. 阶段总览（谁做什么）

```
S1 SSH 授权（用户 5 分钟，1Panel 网页终端）
S2 ECS 侧准备（我出 bootstrap.sh，用户在 1Panel 终端跑 / 或授权我经 SSH 跑）
S3 本地构建 + 发布产物（我做：npm build ×2 → publish.sh www / lab）
S4 不切流量自测（我做：curl --resolve 直打 ECS IP 验三域名 + 真404 + 落地页）
S5 HTTPS 证书（二选一，见 §4）
S6 DNS 切解析（用户在 Cloudflare 操作，4 条记录，见 §5）
S7 线上回归（我做：全 slug 抽查 + 留资链路 + 备案号 + 收录提交解锁）
S8 收尾（观察 48h 后拆旧绑定；接入备案信息一致性自查）
```

> S1–S4 全程**不碰线上流量**，随时可停。真正切流量只在 S6 一步，回滚 = 改回 DNS（10 分钟 TTL 内生效）。

## 2. S1：SSH 公钥授权（用户侧，唯一前置）

1. 我已在本地生成发布专用密钥：`~/.ssh/nbyteair_ed25519`（私钥不出本机）。公钥内容我会贴在对话里。
2. 用户打开 1Panel（http://123.57.239.20:10158/61d242ac97）→「主机」→「终端」以 root 进入，执行：
   ```bash
   mkdir -p ~/.ssh && chmod 700 ~/.ssh
   echo '（粘贴我给的公钥，ssh-ed25519 AAAA... nbyteair-deploy）' >> ~/.ssh/authorized_keys
   chmod 600 ~/.ssh/authorized_keys
   ```
3. 完成后告诉我，我从本机 `ssh -i ~/.ssh/nbyteair_ed25519 root@123.57.239.20 'echo OK'` 验证。

## 3. S2–S3：ECS 准备与发布

- 服务器端一键准备脚本：`deploy/ecs/bootstrap.sh`（装/复用 nginx、建 /srv/www 目录、放 nbyteair.conf、只启用 80、nginx -t + reload）。在 1Panel 终端里 `bash bootstrap.sh`，或授权我 SFTP 上传后经 SSH 执行。
- ⚠️ 脚本会先探测 80 是否被 OpenResty/Docker 占用（1Panel 常见自带），占用则走 1Panel 的 OpenResty conf.d 路线而不是另装 nginx——探测结果出来我再定，配置内容两边通用。
- 发布（本地执行，两仓库产物都推）：
  ```bash
  cd "C:/Users/Jiuze/WorkBuddy/官网-新字节航空/nbyte-air-main"
  npm run build
  ECS_HOST=123.57.239.20 ECS_USER=root SSH_KEY=$HOME/.ssh/nbyteair_ed25519 bash deploy/ecs/publish.sh www

  cd "D:/wbspace/网站--新字节航空/low-altitude-lab"
  npm run build
  ECS_HOST=123.57.239.20 ECS_USER=root SSH_KEY=$HOME/.ssh/nbyteair_ed25519 \
    bash "C:/Users/Jiuze/WorkBuddy/官网-新字节航空/nbyte-air-main/deploy/ecs/publish.sh" lab
  ```

## 4. S4→S5：自测与证书（时序关键，二选一）

**S4 自测（DNS 不动）**：改本机 hosts 太脏，直接用 curl 绑 IP 验证：
```bash
curl -sk --resolve www.nbyteair.com:443:123.57.239.20 https://www.nbyteair.com/ -o /dev/null -w "%{http_code}\n"
# 证书签发前 443 必失败属预期，重点测 80：
curl -s --resolve www.nbyteair.com:80:123.57.239.20 http://www.nbyteair.com/ | grep -c 新字节
# 不存在路径必须 404：
curl -s -o /dev/null -w "%{http_code}\n" --resolve lab.nbyteair.com:80:123.57.239.20 "http://lab.nbyteair.com/no-such-page-xyz"
```

**S5 证书两条路（我的推荐：路线 ①）**：

| 路线 | 做法 | 优点 | 代价 |
|---|---|---|---|
| ① DNS-01（推荐） | 用户去 Cloudflare 建一个 API Token（仅 `Zone / nbyteair.com / DNS 编辑` 权限）→ ECS 上 `certbot certonly --dns-cloudflare` **在切 DNS 之前**签好两域证书 | **切流量零中断**，https 一步到位 | 要装 certbot cloudflare 插件（一条 pip 命令）+ 用户建一次 Token |
| ② HTTP-01 | 先切 DNS → certbot --nginx 现场签 | 不建 Token | 切流到签成之间数分钟 https 不可用（低峰可接受）；certbot 改 nginx 配置需复核 |

> 注意：路线 ② 用 certbot 前先把 nbyteair.conf 两个 443 块的证书路径就位（certonly 手工签 + 指路径最稳），避免 certbot --nginx 自动改写引入意外。

### ✅ S5 已完成（2026-12-26 02:40，走路线 ①）

- certbot 5.12.1 + dns-cloudflare 插件经 **pip3** 安装（dnf 仓库无 certbot 包）
- Cloudflare API Token（Edit Zone DNS 权限）存 `/etc/letsencrypt/cloudflare.ini`（600）
- 签发**双域 SAN 证书**（www+lab 一张，CN=www.nbyteair.com，SAN 含 lab），路径 `/etc/letsencrypt/live/www.nbyteair.com/`，到期 2027-03-25
- 踩坑：此前有一次中断的签发留下 live 目录残留，certbot 报 "live directory exists" 拒签 → `rm -rf live/archive/renewal.conf` 后重签成功
- 自动续期：pip 装无 systemd timer → 已建 `/etc/cron.d/certbot-renew`（每日 03:00/15:00 renew + post-hook reload nginx），另有 renewal-hooks/deploy 兜底
- 绑 IP 自测不带 `-k` 全 200，证书链 Let's Encrypt YE2 验证通过

## 5. S6：DNS 切解析（用户在 Cloudflare，按 DNS变更清单.md）

当前 4 条（12-25 恢复后实况）→ 目标：

| 记录 | 现值 | 目标值 | 备注 |
|---|---|---|---|
| `@` CNAME → nbyte-air.pages.dev (Proxied) | — | **删，改 A 123.57.239.20（DNS only）** | 裸域 301→www 由 nginx 做 |
| `www` CNAME → nbyte-air.pages.dev (Proxied) | — | **A 123.57.239.20（DNS only，灰云）** | ⚠️ 必须灰云：橙云回源 https 会因 SNI/证书链多一层，且 IP 变化时 CF 边缘证书反而掩盖接入一致性证据 |
| `lab` CNAME → lab.nbyteair.com.pages.dnsoe6.com (DNS only) | — | **A 123.57.239.20（DNS only）** | EdgeOne 归属 TXT（edgeonereclaim）保留不删，留作回滚与找回 |
| `news` CNAME → newsnow-691.pages.dev (Proxied) | — | **待用户拍板（§6）** | 与本迁移无关，可暂留 CF |

切换前先手动把三条 TTL 调 600（CF 免费版最低值），等 10 分钟再改值，改完 `nslookup` 三域确认回的是 123.57.239.20。

## 6. news 子域处置（✅ 已拍板 2026-12-25：选 A 暂留 CF，后续没用过可考虑直接删）

`news.nbyteair.com` 是指向 Cloudflare Pages 的资讯站（newsnow），备案主体覆盖 nbyteair.com 全子域。两个选项：
- **A（默认建议）**：暂留 CF 不动。风险点：备案口径上「网站实际接入商与备案接入商不一致」主要针对**已备案并对外提供服务的境内站点**；news 是工具性子站，且管局核查以 www/主站为主。观察期若收到核查通知再迁 ECS（在 ECS 加一个 server 块即可，10 分钟工作量）。
- **B（最干净）**：news 一并迁 ECS（加 server 块 + 重新部署 newsnow 到 /srv/www/news）。多一个运维对象。
- 迁移日不阻塞：无论选哪个，www/lab 两条先切。

## 7. S7：线上回归清单（切完 DNS 我做）

1. 三域名 https 200 + `Server: nginx`
2. 官网落地页抽查（`/weifang-uav-training/` 等 T3 页）+ 首页含 `鲁ICP备2026009802号-3`
3. 实验室 76 个预渲染 slug 全 200、随机路径真 404（noindex `_404.html`）
4. bundle 哈希与本地 dist 一致（防 CDN 缓存旧版）
5. **留资链路回归**：POST 测试 → SCF 返回 saved/notified → 企微收到（SCF 在腾讯云，域名不变 CORS 不用改，但必须实测）
6. 移动端 UA + PC UA 各抓一次首页
7. 解锁搜索优化：百度资源平台重提 sitemap/抓取诊断（`百度收录提交操作指引.md`）

## 8. S8：收尾（48h 观察期后）

- nginx access log 无异常 4xx/5xx 后：Cloudflare Pages 两个项目、EdgeOne Pages 项目**保留为归档不删**（README §「不要动的东西」口径不变），仅解除域名绑定记录。
- 阿里云备案后台核对：接入信息（IP 123.57.239.20）与实际解析一致——这正是本次迁移要达成的合规闭环（此前 CF/EdgeOne 境外托管与备案接入商不一致，是注销风险源头）。
- 公安联备案（12-26 提醒事项）：网站实际开通状态此时才完整成立，公安侧接入商同样填阿里云。

## 8.5 S6/S7 完成记录（2026-12-26 02:50）

- **S6**：用户 Cloudflare 改 3 条 A→123.57.239.20 灰云，news/TXT 保留。nslookup 1.1.1.1 + 8.8.8.8 均回 ECS IP ✓
- **补签三域证书**：首签只含 www+lab SAN，裸域 https 握手失败 → certbot --force-renewal 重签 `-d nbyteair.com -d www -d lab` 三域一张；nbyteair.conf 加裸域 443→301 www 块
- **S7 全绿**：三域 https 严格校验 200 / Server nginx 1.30.7；lab 75 目录页+首页+sitemap+robots 全 200；随机路径真 404；bundle 哈希本地=远端（www `BfmP8f1Z`、lab `CsU1sKni`）；官网静态层含备案号（lab 备案号在 React 层，与迁移前一致）；留资 POST `{ok:true,saved:true,notified:true}`；移动端 UA 200
- **测试线索**：13800001111「迁移回归测试」会进企微群，见到即忽略

## 9. 回滚（任一阶段）

- S6 之前：线上零影响，直接停。
- S6 之后异常：Cloudflare 把 @ / www / lab 改回 §5「现值」列（备份见桌面 `nbyteair.com.txt`），TTL 600 → 10 分钟内全网回到 CF Pages + EdgeOne，两平台部署链未动、随时可用。
- 发布错版：ECS 上 `mv /srv/www/nbyteair.old /srv/www/nbyteair`（lab 同理），秒级。
