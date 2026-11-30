#!/usr/bin/env bash
# 发布官网 dist 到阿里云北京 ECS
# ---------------------------------------------------------------------------
# 用法（本地 Mac/Linux）：
#   ECS_HOST=123.57.239.20 ECS_USER=root SSH_KEY=~/.ssh/nbyteair_ed25519 \
#     bash deploy/ecs/publish.sh www
#
#   ECS_HOST=123.57.239.20 ECS_USER=root SSH_KEY=~/.ssh/nbyteair_ed25519 \
#     bash deploy/ecs/publish.sh lab
#
# 参数：www | lab（必填），分别发布到 /srv/www/nbyteair 和 /srv/www/lab
#
# 安全：所有连接信息走环境变量，脚本内无密码、无硬编码 IP。
# 前置：本地 npm run build 已执行；SSH 密钥已加到 ECS 的 authorized_keys。
# ---------------------------------------------------------------------------
set -euo pipefail

SITE="${1:-}"
if [[ "$SITE" != "www" && "$SITE" != "lab" ]]; then
  echo "用法: bash publish.sh www|lab" >&2
  exit 2
fi

: "${ECS_HOST:?请设置 ECS_HOST}"
: "${ECS_USER:?请设置 ECS_USER}"
: "${SSH_KEY:?请设置 SSH_KEY（私钥路径）}"

# 按站点选源码目录与远端目标
case "$SITE" in
  www)
    if [[ -f "D:/wbspace/网站--新字节航空/low-altitude-lab/dist/index.html" ]]; then
      echo "警告：当前在实验室路径？请从官网仓库根目录执行" >&2
    fi
    SRC_DIR="dist"
    REMOTE_DIR="/srv/www/nbyteair"
    BUILD_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
    ;;
  lab)
    SRC_DIR="D:/wbspace/网站--新字节航空/low-altitude-lab/dist"
    REMOTE_DIR="/srv/www/lab"
    BUILD_ROOT="D:/wbspace/网站--新字节航空/low-altitude-lab"
    ;;
esac

DIST_PATH="$BUILD_ROOT/$SRC_DIR"
if [[ ! -f "$DIST_PATH/index.html" ]]; then
  echo "错误：找不到 $DIST_PATH/index.html，请先 npm run build" >&2
  exit 3
fi

SSH="ssh -i $SSH_KEY -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 ${ECS_USER}@${ECS_HOST}"

echo "[1/4] 生成带 noindex 的 404 页面"
NOT_FOUND="$DIST_PATH/_404.html"
if [[ "$SITE" == "www" ]]; then
  SITE_TITLE="新字节航空"
  BACK_URL="https://www.nbyteair.com/"
  BACK_TEXT="返回官网首页"
else
  SITE_TITLE="低空原理实验室"
  BACK_URL="https://lab.nbyteair.com/"
  BACK_TEXT="返回实验室首页"
fi
cat > "$NOT_FOUND" <<EOF
<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>页面不存在 · $SITE_TITLE</title>
</head>
<body style="font-family:system-ui,sans-serif;max-width:640px;margin:15vh auto;padding:0 24px;color:#1a2540">
<h1 style="font-size:28px">404 · 页面不存在</h1>
<p>这个地址没有内容，可能是链接失效或输入有误。</p>
<p><a href="$BACK_URL" style="color:#2563eb">$BACK_TEXT</a></p>
</body>
</html>
EOF

echo "[2/4] 同步到临时目录（不覆盖线上）"
$SSH "mkdir -p ${REMOTE_DIR}.next && rm -rf ${REMOTE_DIR}.next/*"
rsync -az --delete -e "ssh -i $SSH_KEY -o StrictHostKeyChecking=accept-new" \
  "$DIST_PATH/" "${ECS_USER}@${ECS_HOST}:${REMOTE_DIR}.next/"

echo "[3/4] 原子切换（rm current + mv next，秒级）"
$SSH "set -e
  if [ -d ${REMOTE_DIR} ]; then
    rm -rf ${REMOTE_DIR}.old
    mv ${REMOTE_DIR} ${REMOTE_DIR}.old
  fi
  mv ${REMOTE_DIR}.next ${REMOTE_DIR}
  echo 'switched'"

echo "[4/4] 冒烟测试"
$SSH "set -e
  test -f ${REMOTE_DIR}/index.html
  test -f ${REMOTE_DIR}/_404.html
  grep -q 'noindex' ${REMOTE_DIR}/_404.html
  echo 'OK: index.html + _404.html(noindex) 就位'"

echo "完成：$SITE 已发布到 ${ECS_HOST}:${REMOTE_DIR}"
echo "回滚：$SSH 'mv ${REMOTE_DIR}.old ${REMOTE_DIR}'（如有 .old）"
