# 领航手记交互式安装导航

## 1. STOP BEFORE INSTALL

仅收到链接或「帮我安装」时，先问下一节的三个安装问题和可选的外观问题。此时可只读查看仓库、脚本和公开入口。等待用户回答，给出推荐方案及关键使用条件，再等用户确认。确认前禁止执行 `pip install`、创建虚拟环境或数据库、打包、启动服务以及对外部署。用户没有回复时保持等待。

首条消息已明确模式和设备时，跳过已回答的问题。补齐交付范围等必要条件，简短复述将采用的方案。如果用户已明确授权在该设备执行该方案，复述后可以执行。推荐方案与用户原要求不同时，等待用户重新选择。只要链接或操作命令的请求只交付对应内容。

## 2. 安装前的四个问题

> 1. 你打算怎么用？A 单台设备自己用。B 电脑和手机在家或宿舍同一个 Wi-Fi 下免费同步。C 出门用 5G 时，电脑和手机也要随时同步。
> 2. 你手头有什么？告诉我手机是 iPhone 还是安卓、电脑是 Windows、Mac 还是 Linux。如果已有云服务器，也可以一起说，有域名的话提一句。
> 3. 希望我帮到哪一步？给我一个能直接打开的网址、在当前电脑装好并启动、给我云端部署命令，或直接帮我部署到服务器。
> 4. 外观可选。默认是星轨二次元杂志风，也可选 A 奶油墨绿杂志风、B 清爽 SaaS 风、C 粉色手账风、D 深色仪表盘风，或发参考图、模板由 Agent 定制。应用图标和左上角标志可沿用默认，也可以上传一张替换。启动加载图也可以单独上传。回复「默认」即可跳过。
>
> 可以回「B，Windows + 手机，帮我装好」。

用户答「默认」「按你推荐来」或没有提出外观要求，直接使用 `star-rail`，应用图标和加载图使用发行版内置的素材。这两份素材与作者个人工作台当前使用的图标和加载图一致。只上传其中一项时，另一项继续使用内置素材。

### 按用户选择配置外观

1. 修改 `brand.config.json` 的 `theme`。默认用 `star-rail`，A 到 D 分别用 `cream-forest`、`clean-saas`、`pink-journal`、`dark-dashboard`。自定义主题填新主题的文件名，不带扩展名。个人项目也可以通过 `brand.local.json` 只覆写 `theme`。
2. 将用户提供的图标或加载图存到 `static/brand/local/`，在 `brand.local.json` 中分别填写 `icon` 和 `loadingSplash.image`。用含 Pillow 的 Python 运行 `python scripts/apply_brand.py`，再核对网页标签图标、PWA 清单、苹果主屏幕图标、侧栏与手机顶部标志和慢启动画面。已有桌面快捷方式在图标路径变化后重新生成。浏览器已安装的项目如果仍显示旧图标，可移除旧图标后重新安装。
3. 用户发来界面截图、模板或风格描述时，先读 [主题定制规范](THEME_CUSTOMIZATION.md)。通过新主题文件和品牌配置定制外观，沿用原有组件、数据和存储。
4. 已托管的公共网址使用发布时选定的品牌。用户希望定制浏览器版时，需要自己的静态入口。私有品牌构建运行 `npm run build:static -- dist-private --private-brand`。上传产物前确认用户授权及其中的素材可以对目标受众公开。

## 3. 根据回答选择方案

| 用户的条件 | 推荐 | 执行前怎么说 |
| --- | --- | --- |
| 只在手机或电脑单端使用 | 方案一 | 直接走浏览器版。只有手机时，用静态网页并添加到主屏幕，手机无需安装 Python。 |
| 有电脑和手机，只需同 Wi-Fi 免费同步 | 方案二 | 电脑开着、两台设备连同一个 Wi-Fi 就能实时同步。电脑休眠或手机切到外出流量时暂时无法同步。确认用户接受后执行。 |
| 外出用 5G 也要实时同步，手头没有云服务器 | 等用户选择 | 两台设备需要一台平时一直开着、从外网也能连上的服务器来接收和保存记录。可先选方案二免费同 Wi-Fi 同步，或选方案一单端使用，换设备时导出并恢复备份。也可以等备好服务器后再选方案三。等待用户拍板。 |
| 有云服务器，且需要公网实时同步 | 方案三 | 确认系统与版本（例如 Ubuntu/Debian）、已有域名或可用的 HTTPS 入口、目标数据目录和是否已有部署。确认是提供命令，还是获得授权后连接指定服务器执行。缺少可用 HTTPS 入口时先确认如何提供入口。 |

## 4. 执行、验证与交付

执行命令前定位仓库根目录，优先复用已授权的工作区。如果需要源码，按用户提供的 URL 和分支克隆。地址中的尖括号以及下方示例域名和路径都需替换成用户的实际值。

### 方案一 · 纯本地单端版

1. 优先检查 [公开浏览器版](https://fushuyiliu.github.io/linghang-shouji-public/) 或用户已有的 Pages 部署。只有页面能打开、显示「本机模式」并可进入工作台时才交付实际地址。仓库的 [Pages 工作流](../.github/workflows/deploy-pages.yml) 也可用于自行托管。
2. 若暂无可用网址，且用户只想打开网页，把缺少托管地址的情况说清楚。先确认是否愿意使用自己的静态托管，再启动构建或发布。有电脑并希望打包时，确认 Node.js 22+ 和 npm 可用，从仓库根目录运行 `npm run build:static`，默认产物为 `dist/`，构建无需 `npm ci`。用 GitHub Pages 时在 Settings → Pages 选择 GitHub Actions，手动运行「Deploy browser-only workbench to Pages」，或用仓库变量 `WORKBENCH_PAGES=true` 开启 `main` 的自动发布。Cloudflare Pages / Vercel 的构建命令为 `npm run build:static`，输出目录为 `dist`。公开发布前确认目标仓库或项目以及用户授权。
3. 验证 `dist/index.html` 和 `dist/manifest.webmanifest`。电脑已有 Python 时，可从根目录运行 `python -m http.server 8080 --directory dist`（解释器叫 `python3` 时替换），在 `http://localhost:8080/` 预览。静态版以页面能打开、显示「本机模式」、测试记录刷新后仍在作为健康检查，无需请求 `/api/health`。用独立的测试浏览器配置。公开站点用实际 HTTPS 地址重复验证。

> 手机打开「已验证的静态网址」。iPhone 在 Safari 点「分享 → 添加到主屏幕」，安卓在 Chrome 菜单选「安装应用」或「添加到主屏幕」。记录只存在当前浏览器中。请定期从「后台管理 → 备份与恢复 → 下载备份」导出 JSON，清理浏览器缓存或站点数据之前再保存一份。

电脑用 Chrome 或 Edge 打开后，在地址栏或浏览器菜单选择「安装应用」，再从应用图标打开一次。安装图标采用当前品牌，启动加载图在等待较长时显示。

### 方案二 · 电脑本机一键版

1. 确认 Windows、macOS 或 Linux，以及 Python 3.11+。用 `python --version`、`python3 --version`，或在 Windows 用 `py -3 --version` 查可用解释器。缺失时引导安装 Python 3.11+。Windows 安装时加入 PATH，Linux 配齐对应的 venv 模块。
2. 在根目录运行 Windows 的 `start.bat --no-pause`（PowerShell 用 `.\start.bat --no-pause`），或 macOS/Linux 的 `sh ./start.sh`。保留进程或终端。启动器创建 `.venv`，按 `requirements.txt` 安装依赖，首次在新目录初始化空 SQLite，再运行 Waitress。已有库时核对其路径并保留。默认端口为 8790，冲突时自动顺延。默认监听 `0.0.0.0`。若用户只要电脑访问，通过本机 `.env` 设置 `WORKBENCH_HOST=127.0.0.1`。依赖失败时使用启动器的镜像回退，也可在 `.env` 调整 `WORKBENCH_PIP_MIRROR`。
3. 从终端读实际地址，验证 `http://127.0.0.1:<端口>/api/health` 返回 HTTP 200，且 `ok` 和 `workbench_ready` 均为 `true`。电脑首次绑定用终端里的私有一次性链接，再在电脑页面点「绑定设备 → 生成链接」，用同 Wi-Fi 的手机打开。条件允许时从手机验证；否则告诉用户已完成哪些电脑端检查，以及手机端尚待验证。一次性链接仅发给本人，15 分钟内使用一次。
4. 询问用户是否要桌面图标。用户同意后，在已启动并绑定的电脑上从仓库根目录运行 `python scripts/create_app_shortcut.py`。若自动检测到的浏览器与首次绑定不同，用 `--browser <可执行文件路径>` 指定。双击图标应以独立 App 窗口打开，启动器会复用本机服务，或在服务停止时拉起。生成失败时按脚本输出，从 Chrome 或 Edge 地址栏或菜单安装应用。

> 电脑打开 `http://127.0.0.1:<实际端口>/`，同 Wi-Fi 的手机打开 `http://<电脑局域网 IP>:<实际端口>/`。首次按终端链接绑定电脑，再从电脑生成手机邀请。手机打不开时，先确认两台设备在同一 Wi-Fi，再确认系统防火墙放行了该端口的专用网络访问。电脑需要保持运行。数据在终端打印的电脑数据目录，建议定期下载备份。

如果终端未发现局域网 IPv4，就交付已验证的电脑地址，按排错条目查找手机地址。

手机打开已绑定的局域网入口后，iOS Safari 点「分享 → 添加到主屏幕」，Android Chrome 点「⋮ → 安装应用」或「添加到主屏幕」。局域网 HTTP 下浏览器可能只提供网页快捷方式。若需要完整 PWA 安装能力，使用 HTTPS 可访问的入口。

### 方案三 · 云服务器自托管版

1. 确认授权的服务器、部署目录、HTTPS 入口、运行账户、持久数据目录和端口。已有服务先核查现行配置与库位置，升级前备份。可将 [`.env.example`](../.env.example) 复制为私有 `.env` 记录部署设置。该文件由本机启动器读取。云端直接运行 `app.py` 时，使用 `--data` 和 `--port` 传数据目录及端口。需要备案标签时，通过服务进程环境传 `WORKBENCH_FILING_LABEL`。无需自填同步密钥，设备邀请和本地凭据由应用生成，妥善保管，避免提交到 Git 或发送到公共频道。
2. 从服务器的仓库根目录安装依赖。以下用 `/var/lib/linghang-shouji` 作持久目录示例，先确认运行账户可写。

   ```sh
   python3 -m venv .venv
   .venv/bin/python -m pip install -r requirements.txt
   ```

   用 systemd 常驻管理 Waitress。参考仓库的 [现有服务文件](../ops/wechat-hub.service)，为新部署改成自己的账号、绝对路径和端口。以下为配置示例，已有部署应保留原服务的权限和加固配置。

   ```ini
   [Unit]
   Description=Linghang Shouji Workbench
   After=network.target

   [Service]
   User=workbench
   WorkingDirectory=/opt/linghang-shouji
   EnvironmentFile=-/opt/linghang-shouji/.env
   ExecStart=/opt/linghang-shouji/.venv/bin/python app.py --data /var/lib/linghang-shouji --port 8790 --secure-cookie
   Restart=on-failure

   [Install]
   WantedBy=multi-user.target
   ```

   新部署可将配置保存为 `/etc/systemd/system/linghang-shouji.service`（服务器上的目标路径）。确认路径、账户和目录权限后，用授权的管理员执行 `sudo systemctl daemon-reload` 和 `sudo systemctl enable --now linghang-shouji.service`，再检查环回地址的健康接口。已有服务使用其实际服务名。

3. 用 Nginx 在已配置证书的 HTTPS 站点内转发到环回地址，保留原 Host，关闭代理缓冲以便及时传输 SSE。服务器版通过 `/api/workbench/events` 接收事件，前台也约每 2.5 秒轮询一次。修改端口时同步修改代理。配置后运行 `nginx -t`，通过后再重新加载配置。 [Nginx proxy_buffering 文档](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_buffering)

   ```nginx
   location / {
       proxy_pass http://127.0.0.1:8790;
       proxy_http_version 1.1;
       proxy_set_header Host $http_host;
       proxy_set_header X-Forwarded-Proto $scheme;
       proxy_buffering off;
       proxy_read_timeout 120s;
   }
   ```

4. 上线后按顺序验收。第一步，用公网 HTTPS 打开页面并检查 `/api/health` 返回 HTTP 200 及两个就绪字段，确认未绑定的客户端不能读取工作台。第二步，首次在管理员私有终端运行 `.venv/bin/python app.py --data /var/lib/linghang-shouji --workbench-invite https://workbench.example.com`，绑定后邀请第二台设备，用电脑和手机分别验证双向同步，可让手机切到移动流量核对公网访问。第三步，下载一份 JSON，并在隔离测试工作台做恢复演练。未经明确确认，禁止在现有生产库上做覆盖恢复。

> 你的工作台可以从「已验证的 HTTPS 地址」打开。首次绑定请使用管理员私有终端生成的一次性链接，再从工作台绑定手机。数据保存在「服务器实际目录」。公网访问、双端同步和备份恢复分别按实际结果报告，待用户验证的项目单独说明。

电脑在 Chrome 或 Edge 的地址栏或菜单安装应用。iOS Safari 点「分享 → 添加到主屏幕」，Android Chrome 点「⋮ → 安装应用」或「添加到主屏幕」。请用户点图标打开一次，检查品牌图标和同步状态。等待较长时会显示当前配置的启动加载图。

## 5. 常见卡点处理

1. **端口占用**。本机启动先看终端自动顺延后的端口。如果需要固定入口，在 `.env` 中选空闲的 `WORKBENCH_PORT`，重启后按实际地址复查。在云端同步检查 CLI 端口、代理转发和健康检查地址。
2. **手机访问不到**。核对电脑仍在运行、设备连同一 Wi-Fi 和打印的 IPv4。Windows 只放行专用网络的实际端口，不关闭整个防火墙。宿舍或访客网络可能隔离设备，也可在 `.env` 填写正确的 `WORKBENCH_LAN_IP`。
3. **pip 慢或超时**。先看终端原始错误与镜像回退结果。本机启动器支持在 `.env` 调整 `WORKBENCH_PIP_MIRROR`。云端 venv 安装可按需要为同一条 pip 命令指定可信的 `--index-url`。
4. **Python 版本不匹配**。确认脚本实际使用的解释器为 3.11+，Linux 补齐 venv 模块。旧虚拟环境失效时，先区分 `.venv` 与数据目录，只按需重建依赖环境。
5. **旧数据或新库不符合预期**。核对本机 `WORKBENCH_DATA` 或云端 `--data` 指向的目录，默认数据库文件是 `archive.sqlite3`。新库应该为空。旧工作台若显示为空，先确认指向原库和原绑定入口。测试用独立目录，迁移或恢复前备份目标工作台。
