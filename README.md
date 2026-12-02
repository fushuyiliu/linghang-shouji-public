# 领航手记

领航手记是一个带星轨视觉的个人工作台。

这里是供个人用户使用和自托管的稳定版，更新经过作者日用验证后发布。三种部署方式共用同一套工作台功能和 JSON 备份格式。

> [!IMPORTANT]
> **交给 WorkBuddy、Cursor、Claude Code 或 Codex 时，可复制这句话**
>
> 请先阅读这个 GitHub 仓库的 README 和 AGENTS.md，先向我确认使用场景、设备和希望你做到哪一步，再帮我选合适的方案完成安装。仓库链接是 https://github.com/fushuyiliu/linghang-shouji-public 。
>
> 🤖 **AI Agent 注意**。执行安装命令前，务必阅读 [AGENTS.md](AGENTS.md)，按 [交互式安装导航](docs/AGENT_INSTALL_NAVIGATOR.md) 完成三个问题并确认方案。

写下每天的三件主线任务和心得，完成主线给像素卡带充能。星轨日历可以回看每日记录和补打卡。目标冲刺、日程、习惯、单双周课表、看板和账本可以按需添加、排序和管理。总览可快速填写日期、类别、内容与金额，进入账本后可通过绯红星轨月历按日查看账目。

**当前版本 2.7.3**。记账页合并月消费概览，窄屏日历完整展示常见金额。总览保留「快速记账」。[记账改版说明](docs/workbench-ledger-calendar.md)

<img src="docs/screenshots/ledger-desktop.png" alt="领航手记 2.7.1 桌面记账" width="640">
<img src="docs/screenshots/ledger-mobile.png" alt="领航手记 2.7.1 手机记账" width="200">

下方总览图为 2.7.0。所有截图均为合成资料。

<img src="docs/screenshots/desktop.png" alt="领航手记 2.7.0 桌面总览" width="640">
<img src="docs/screenshots/mobile.png" alt="领航手记 2.7.0 手机总览" width="200">

| 方式 | 适合谁 | 记录保存在 | 跨设备 |
| --- | --- | --- | --- |
| 浏览器本机版 | 手机单端、电脑单端 | 当前浏览器的站点数据库 | 用 JSON 备份迁移 |
| 电脑本机服务 | 电脑单端、同 Wi-Fi 的电脑与手机 | 电脑上的 SQLite | 电脑开着服务，两端实时同步 |
| 云服务器 | 跨网络、全天候访问 | 云服务器上的 SQLite | HTTPS 设备绑定后实时同步 |

## 方式一 · 零安装的浏览器本机版

打开 [领航手记浏览器本机版](https://fushuyiliu.github.io/linghang-shouji-public/) 即可使用。这个入口适合只在一台手机或电脑上记录。也可以从自己的仓库或静态托管项目部署一份。

- iPhone 用 Safari 打开站点，点「分享 → 添加到主屏幕」。
- Android 用 Chrome 打开站点，点菜单中的「安装应用」或「添加到主屏幕」。
- 顶部显示「本机模式」。在同一站点、同一浏览器配置下刷新会保留数据。应用资源首次在线加载后，可离线打开和保存。

### 构建并发布

在仓库根目录使用 Node.js 22 或更新版本。构建本身无需 npm 安装步骤。

```sh
npm run build:static
```

默认输出 `dist/`。也可使用 `npm run build:static -- <输出目录>`。选用干净的输出目录，上传整个目录。静态版通过 HTTP 或 HTTPS 打开。用本机预览可运行 `python -m http.server 8080 --directory dist` 并打开 `http://localhost:8080/`。手机安装和离线缓存请使用 HTTPS 站点。

- **GitHub Pages** 在仓库 Settings → Pages 中选择 GitHub Actions，再到 Actions 手动运行「Deploy browser-only workbench to Pages」。若要在 `main` 更新时自动部署，在仓库的 Actions Variables 中添加 `WORKBENCH_PAGES=true`。公开仓库可用 GitHub Free，私有仓库的 Pages 可用性取决于计划。 [GitHub Pages 工作流文档](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
- **Cloudflare Pages / Vercel** 使用静态项目，构建命令填 `npm run build:static`，输出目录填 `dist`。 [Cloudflare Pages 文档](https://developers.cloudflare.com/pages/framework-guides/deploy-anything/) · [Vercel 构建配置文档](https://vercel.com/docs/deployments/configure-a-build)

## 方式二 · 电脑一键启动，同 Wi-Fi 免费同步

- Windows 双击 `start.bat`。macOS / Linux 在仓库根目录运行 `sh ./start.sh`。
- 第一次按终端提示打开「首次绑定电脑」链接。绑定成功后可以收藏普通的 `http://127.0.0.1:<端口>/` 地址。
- 手机和电脑连同一个 Wi-Fi。在电脑工作台点击「绑定设备 → 生成链接」，用手机浏览器打开该一次性链接。之后手机访问终端打印的局域网地址。
- 保持电脑上的服务运行。关闭终端或按 Ctrl+C 会停止服务，下次启动仍使用原数据。端口或电脑 IP 改变后，请以终端新打印的地址为准，必要时重新绑定。

默认监听 `0.0.0.0`。在可信 Wi-Fi 下使用，并仅允许操作系统防火墙的专用网络访问。若找不到或无法从手机打开局域网地址，可核对电脑的 Wi-Fi IPv4、访客网络的设备隔离和防火墙。需要指定 Wi-Fi 地址时，将 `.env.example` 复制为 `.env`，填写 `WORKBENCH_LAN_IP`。

## 方式三 · 云服务器全天候同步

已有部署继续使用现有的 `app.py`、Waitress 进程管理配置及原数据目录。更新前做数据库一致性备份。若自己的站点需要显示备案信息，通过进程环境配置 `WORKBENCH_FILING_LABEL`。

新部署可以在服务器仓库根目录执行下面的命令。先把示例数据路径替换成自己的持久目录。

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python app.py --data /var/lib/linghang-shouji --port 8790 --secure-cookie
```

用 Caddy 或 Nginx 做 HTTPS 反向代理，转发到 `127.0.0.1:8790`。代理应保留原始主机，并及时转发 `/api/workbench/events` 的 SSE 响应。健康检查为 `/api/health`。首次绑定可由管理员在服务器私有终端执行下面的命令，把其中的 HTTPS 站点地址换成真实入口。

```sh
.venv/bin/python app.py --data /var/lib/linghang-shouji --workbench-invite https://workbench.example.com
```

同一账号的后续设备由已绑定设备生成邀请。服务器模式沿用现有会话、设备邀请、事务、版本冲突检查和 SSE 加轮询。

## 备份、恢复与数据位置

工作台打开「后台管理 → 备份与恢复 → 下载备份」。下载的 JSON 包含看板、账目、板块、主线、每日记录与旧版记录。浏览器版和服务器版使用同一份格式。迁移时在目标工作台进入「恢复备份」，选择该文件并确认。恢复会替换文件中包含的数据，请先备份目标工作台。

- 本机浏览器版使用 IndexedDB。清理站点数据、换浏览器、换网址或换手机前，先导出一份备份。备份文件含你的记录，请妥善保管。
- 本机和云服务器版默认使用所选数据目录的 `archive.sqlite3`。默认目录为仓库下的 `data/`，本机可用 `WORKBENCH_DATA`，云端继续用 `--data` 设置。用 SQLite 在线备份或停服务后备份整个数据目录，可以同时保留服务与账户状态。
- 新设备绑定私有工作台时，一次性链接限本人使用。局域网 HTTP 请保留在可信 Wi-Fi 内。公网请通过 HTTPS 反向代理。

## 开发与验收

前端是原生 HTML、CSS 和 ES 模块，后端使用 Flask、Waitress 和 SQLite。工作台前端入口是 `static/workbench.html` 与 `static/dashboard.js`。带服务器的页面默认使用 `server` 存储。静态构建写入 `local` 存储配置并生成独立站点外壳及 Service Worker。

安装 Python 依赖与 npm 开发依赖后，可以运行以下命令。浏览器验收会先测试纯静态站点，再启动隔离的本机服务器，并在退出时清理合成测试库。

```sh
python -m unittest -q test_workbench
npm ci
npx playwright install chromium
npm run test:workbench
```

浏览器测试默认使用仓库内 `.venv` 的 Python。可用 `WORKBENCH_PYTHON` 指定已经安装依赖的解释器，用 `WORKBENCH_CHROMIUM` 指定已有的 Chromium 或 Chrome。用 `WORKBENCH_TEST_ROOT` 指定测试临时目录。
