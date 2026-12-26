# MewQ Motion 授权服务

独立部署到你控制的 Linux 服务器。桌面安装包只包含公钥和公开网址。发码、续期、换机、撤销均需登录服务器运行命令，未开放公网管理接口。支付和自动续扣需另接商户平台。

## 已部署实例的日常管理

通过 SSH 登录后执行以下命令。已部署实例不要再次初始化。发码、换机的输出包含客户密钥，请勿发到公开频道。

```bash
sudo systemctl status mewq-license --no-pager
sudo mewq-license buyout
sudo mewq-license subscription 30
sudo mewq-license renew 授权ID 30
sudo mewq-license transfer 授权ID
sudo mewq-license revoke 授权ID
```

服务使用独立系统账户和 /opt/mewq-license 下的 Python 环境。数据存放在 /var/lib/mewq-license。备份时对在线数据库使用 SQLite backup API，并加密保存签名密钥、TLS 密钥及证书。在隔离环境验证恢复结果。只重启 mewq-license，无需操作 Docker 或现有站点。

当前独立 HTTPS 服务监听 TCP 8443，MEWQ_DIRECT_TLS=1 启用每个进程每个直连 IP 每分钟 60 次请求的限制，超限返回 429。云防火墙也需要允许该端口。可在外部网络将下方命令中的地址换成客户端 endpoint，用服务器上的公开 tls.pem 验证。空对象应返回 403，不要禁用证书校验。

```bash
curl --cacert tls.pem -i -H 'Content-Type: application/json' -d '{}' https://服务器IP:8443/v1/license
```

当前自签证书于 2031 年 12 月 18 日到期。更换证书或服务器 IP 前需提前分发含新信任配置的桌面版本，并安排过渡期。迁移到公共可信域名时可将 tlsCertificate 清空，使用系统默认信任链。授权签名密钥与 HTTPS 证书独立，迁移时保留原签名密钥。

## 新实例初始化

使用非 root 的专用服务账号，推荐 Python 3.12 和 SQLite 3.35 以上。将本目录单独上传到服务器。在包含 license_service.py 的目录执行以下命令。数据目录应在网站和仓库之外。

```bash
umask 077
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
export MEWQ_LICENSE_HOME="$HOME/.mewq-license"
python license_service.py init
```

只初始化一次。命令输出公钥，以后用 `python license_service.py public` 重新查看。服务与管理命令必须使用同一个账号和 MEWQ_LICENSE_HOME。私钥 signing.key 禁止上传至仓库、客户端或静态网站。对私钥、SQLite 数据库与订单对应关系做加密备份并验证恢复。私钥丢失后，旧客户端将不能验证新签名。

## 部署

```bash
.venv/bin/gunicorn --bind 127.0.0.1:8791 --workers 2 --timeout 20 license_service:application
```

用 systemd 或现有进程管理器托管，设置工作目录、专用用户、UMask=0077、MEWQ_LICENSE_HOME 的绝对路径及上述启动命令。只让 HTTPS 反向代理对外提供 POST /v1/license。不要记录请求体、激活码或设备密钥。Nginx 示例中 limit_req_zone 放入 http 块，location 放入具备有效证书的 server 块。

```nginx
limit_req_zone $binary_remote_addr zone=mewq_license:10m rate=10r/m;

location = /v1/license {
    limit_except POST { deny all; }
    client_max_body_size 1k;
    limit_req zone=mewq_license burst=6 nodelay;
    limit_req_status 429;
    proxy_pass http://127.0.0.1:8791;
    proxy_read_timeout 8s;
}
```

不要将反代的普通限流或维护错误改写为 403。客户端将授权服务的 403 当成明确拒绝，并在续验时清除失效凭证。

## 客户端配置

在 apps/desktop/src/settings/motionLicenseConfig.ts 中填写以下公开信息后重新构建客户端。

| 配置 | 内容 |
| --- | --- |
| endpoint | https://你的域名/v1/license |
| tlsCertificate | 独立 HTTPS 服务的公开 PEM 证书，公共可信域名可留空 |
| publicKeyDer | init 输出的 Base64 公钥，一行 |
| buyoutUrl | 自己的 HTTPS 买断购买页 |
| subscriptionUrl | 自己的 HTTPS 订阅和续费页 |

入口位于桌面端设置 → 关于 → 产品激活。没有公钥或服务地址时无法激活，购买链接为空时对应按钮禁用。此版本仅提供授权状态，未锁定已有功能。接付费功能时应在实际执行端复核权益，云端资源由服务端对照订单与有效期检查，不接受网页传来的会员标识。不要把激活码直接用作云端 API 密钥。

## 发货和售后

以下命令在服务器的服务目录运行。每次重新登录都要先激活虚拟环境并设置 MEWQ_LICENSE_HOME。

```bash
. .venv/bin/activate
export MEWQ_LICENSE_HOME="$HOME/.mewq-license"
python license_service.py buyout
python license_service.py subscription 30
python license_service.py subscription 365
```

每条命令创建一份独立授权。输出 id 是运营管理编号，将它与已支付订单关联。code 仅展示一次，私下交给买家，数据库只保存其摘要。订阅天数从发码时开始，未做自动扣费。买断无到期日。

```bash
python license_service.py renew 授权ID 30
python license_service.py transfer 授权ID
python license_service.py revoke 授权ID
```

续期从原到期日和当前时间中较晚者开始。换机命令生成新码，旧码和原安装密钥失去在线权限。退款可撤销授权。清除本机授权只清除本地凭证，不会释放名额。系统重装、安全存储丢失也可能需要换机。当前一个授权绑定一个安装密钥，并非硬件指纹。

## 验收和限制

在测试环境运行 `python -m unittest -v`。用测试数据验证购买入口、首次激活、第二台电脑拒绝、断网、续费、换机、退款及恢复备份。签名凭证离线有效期为 7 天或剩余订阅时长中的较短者。打包版启动时检查授权，通常每 6 小时刷新，网络或存储错误时每 15 分钟重试，手动验证立即联网。离线撤销不会即时生效。长期完全离线、客户端被修改或系统时间遭篡改时，不应依赖本机结果作为服务器授权依据。

正式销售前需接入支付回调验签、订单去重与退款处理，并完成签名安装包和真实服务器联调。切勿根据用户浏览器的支付成功跳转直接发码。
