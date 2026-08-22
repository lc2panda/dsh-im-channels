# Web Channel 外网部署指南（反向代理配置示例）

> 目标：让手机/外部浏览器通过域名 HTTPS 访问 Web Channel（`/mobile` 页面 + `/ws` WebSocket）。
> Web Channel 本身监听 `http://127.0.0.1:<port>`（建议保持回环地址），TLS 由反向代理终结。

## 前置要求

1. `cordis.yml` 中 web 通道配置（关键项）：

```yaml
channels:
  web:
    port: 3081            # 仅本机监听，交给反代对外
    host: 127.0.0.1
    token: '<强随机Token>' # 必填！外网暴露时绝不能空（空则启动时随机生成并打印在日志）
    trustProxy: true      # 反代后必须开启：日志记录真实客户端 IP（X-Forwarded-For）
    maxUploadSize: 52428800
```

2. 一个域名指向你的服务器（或使用 Cloudflare Tunnel 免公网 IP）。

---

## 方案一：Caddy（推荐，自动 HTTPS）

`Caddyfile`：

```caddy
chat.example.com {
    encode gzip
    reverse_proxy /ws 127.0.0.1:3081
    reverse_proxy *   127.0.0.1:3081
}
```

要点：
- Caddy 自动申请/续期 Let's Encrypt 证书；
- `/ws` 单独一条 reverse_proxy 即可透传 Upgrade 头（Caddy 自动处理）。

启动：`caddy run --config Caddyfile`

验证：
```bash
curl https://chat.example.com/api/health          # {"status":"ok",...}
# 浏览器打开 https://chat.example.com/mobile
```

## 方案二：Nginx

```nginx
server {
    listen 443 ssl http2;
    server_name chat.example.com;

    ssl_certificate     /etc/letsencrypt/live/chat.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/chat.example.com/privkey.pem;

    # WebSocket 升级必须单独配置
    location /ws {
        proxy_pass http://127.0.0.1:3081;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 3600s;      # 长连接防误杀
        proxy_send_timeout 3600s;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header Host $host;
    }

    location / {
        proxy_pass http://127.0.0.1:3081;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header Host $host;
        client_max_body_size 60m;      # ≥ maxUploadSize（50MB 默认）
    }
}
```

证书签发参考：certbot --nginx 或 dns-01。

## 方案三：Cloudflare Tunnel（无公网 IP / 免端口映射）

```bash
cloudflared tunnel login
cloudflared tunnel create dsh-chat
```

`~/.cloudflared/config.yml`：

```yaml
tunnel: dsh-chat
credentials-file: /home/me/.cloudflared/<TUNNEL-ID>.json
ingress:
  - hostname: chat.example.com
    service: http://localhost:3081
  - service: http_status:404
```

```bash
cloudflared tunnel route dns dsh-chat chat.example.com
cloudflared tunnel run dsh-chat
```

注意：
- Cloudflare 免费版代理 WebSocket ✅；
- 上传大小受 Cloudflare 免费套餐 100MB 上限约束（默认 50MB 配置安全）；
- 无需自备证书（边缘 TLS）。

---

## 安全清单（外网部署必查）

| 项目 | 要求 |
|------|------|
| Token | 必须设置强随机值；泄露后立即更换并重启通道 |
| host | 保持 `127.0.0.1`，由反代对外；不要 `0.0.0.0` 直接裸奔公网 |
| trustProxy | 反代后设 `true`（否则日志 IP 全是代理地址）|
| enableHttps | 使用方案一/三时**不需要**（边缘 TLS）；仅裸机直挂证书才启用 |
| 上传限制 | 反代 body 大小 ≥ `maxUploadSize`，防止 413 悬案 |
| WS 超时 | Nginx 需调大 read/send timeout（默认 60s 会掐断空闲心跳）|

## 客户端访问

页面：`https://chat.example.com/mobile`  
首次打开输入 Token 与用户 ID（存 localStorage）。WebSocket 由页面自动选择 `wss://`。
