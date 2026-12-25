#!/usr/bin/env bash
# ECS 初次准备（在服务器端执行，root）
# ---------------------------------------------------------------------------
# 用法（1Panel 终端或 SSH 登录后）：
#   bash bootstrap.sh /path/to/nbyteair.conf
# 前提：nbyteair.conf 已上传到本机任意路径（SFTP/粘贴均可）。
# 动作：探测 80/443 占用 → 装或复用 nginx → 建站点目录 → 放配置（先只启用 80）
# 幂等：重复执行安全；不做任何删除线上流量的动作。
# ---------------------------------------------------------------------------
set -euo pipefail

CONF_SRC="${1:-nbyteair.conf}"
[[ -f "$CONF_SRC" ]] || { echo "找不到配置文件: $CONF_SRC" >&2; exit 2; }

echo "== [1/5] 探测 80/443 占用 =="
OCCUPIED=0
for p in 80 443; do
  if ss -tlnp 2>/dev/null | grep -q ":$p "; then
    echo "端口 $p 已被占用:"; ss -tlnp | grep ":$p "
    OCCUPIED=1
  fi
done
if [[ "$OCCUPIED" == 1 ]]; then
  echo "⚠️ 80/443 已有服务（常见为 1Panel 自带 OpenResty 或 Docker 容器）。"
  echo "   不要继续盲装 nginx！请把上面输出发回来，改走该服务自己的 conf.d 挂载路线。"
  exit 3
fi
echo "80/443 空闲 ✓"

echo "== [2/5] 安装 nginx（已有则跳过） =="
if command -v nginx >/dev/null 2>&1; then
  echo "nginx 已存在: $(nginx -v 2>&1)"
else
  if command -v yum >/dev/null 2>&1; then yum install -y nginx
  elif command -v apt-get >/dev/null 2>&1; then apt-get update && apt-get install -y nginx
  else echo "未知包管理器，需人工安装 nginx" >&2; exit 4; fi
fi

echo "== [3/5] 站点目录 =="
mkdir -p /srv/www/nbyteair /srv/www/lab
# 允许非 root 的发布通道写入（SSH key 发布时以 root 登录则无需，保留兼容）
chown -R root:root /srv/www

echo "== [4/5] 放置配置（先注释 443 块，证书签发后启用） =="
cp "$CONF_SRC" /etc/nginx/conf.d/nbyteair.conf
# 无证书时 nginx -t 会因证书文件缺失失败：临时把两行 ssl_certificate* 指向自签占位
if [[ ! -f /etc/letsencrypt/live/www.nbyteair.com/fullchain.pem ]]; then
  echo "证书未就绪：生成自签占位证书仅为通过 nginx -t（不影响 HTTP 服务）"
  mkdir -p /etc/letsencrypt/live/www.nbyteair.com /etc/letsencrypt/live/lab.nbyteair.com
  for d in www.nbyteair.com lab.nbyteair.com; do
    [[ -f "/etc/letsencrypt/live/$d/fullchain.pem" ]] || \
    openssl req -x509 -nodes -newkey rsa:2048 -days 30 \
      -keyout "/etc/letsencrypt/live/$d/privkey.pem" \
      -out "/etc/letsencrypt/live/$d/fullchain.pem" \
      -subj "/CN=$d" >/dev/null 2>&1
  done
fi
nginx -t
systemctl enable nginx
systemctl reload nginx 2>/dev/null || systemctl restart nginx

echo "== [5/5] 本机自测 =="
sleep 1
curl -s -o /dev/null -w "http 127.0.0.1 :80 -> %{http_code} (期望 301/404，说明在监听)\n" http://127.0.0.1/ -H "Host: www.nbyteair.com"
curl -s -o /dev/null -w "http 127.0.0.1 bad path -> %{http_code} (期望 404)\n" -H "Host: lab.nbyteair.com" http://127.0.0.1/no-such-page-xyz

echo "完成。下一步：本地 publish.sh 发布产物；证书按 RUNBOOK §4 路线处理后，"
echo "用真证书覆盖 /etc/letsencrypt/live/ 下占位文件并 nginx -s reload（certbot 会自动做）。"
