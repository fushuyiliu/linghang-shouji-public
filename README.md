# 领航手记 2.9.3

每天选三件最重要的事，给长期目标记进度，再用日历回看哪几天最忙。课表、习惯、看板和账本都能按需添加。

[直接试用浏览器本机版](https://fushuyiliu.github.io/linghang-shouji-public/) · 公开版源码当前版本为 **2.9.3**。

> [!IMPORTANT]
> **AI Agent 强制入口｜把这句话复制给 WorkBuddy、Cursor 或 Claude Code**
>
> 帮我安装 https://github.com/fushuyiliu/linghang-shouji-public 。先读 AGENTS.md 并用三问确认我的用法、设备和外观，等我确认再装。
>
> Agent 必须先读 [AGENTS.md](AGENTS.md)。安装命令集中在[安装执行手册](docs/AGENT_INSTALL_NAVIGATOR.md)。

## 🎉 更新中心

<img align="right" src="docs/screenshots/readme-update.png" alt="手机上的更新中心，分为新增功能、体验优化和问题修复" width="184">

点击工作台顶部的 **🔔 更新**，或打开 **后台管理 → 更新中心 → 查看更新内容**，就能看到最新一版的 ✨ 新增功能、🛠️ 体验优化和 ✅ 问题修复。

- **收到新版提醒**　点「查看更新内容」了解变化，正在忙可以选「稍后」。
- **网页已准备好新版**　先保存手头的编辑，再点「立即更新」。如有提示，请先关闭其他工作台标签页。
- **服务器尚未部署或使用离线安卓安装包**　点「复制 AI 更新指令」，粘贴给能操作安装环境的 AI。先核验备份，再保留原数据、外观和入口升级。
- **离线查看**　断网时仍能阅读上次保存的版本说明，恢复联网后可以手动检查更新。

版本检查只请求当前站点和官方 GitHub Pages 的公开版本文件，不上传任务、账目或笔记。完整的版本沿革保存在仓库的 `CHANGELOG.md`，工作台只展示最新一版。

<br clear="both">

<details>
<summary>查看电脑和手机的首次提醒</summary>

<img src="docs/screenshots/notify-desktop.png" width="600" alt="电脑端更新铃铛和首次提醒">
<img src="docs/screenshots/notify-current.png" width="156" alt="手机端更新铃铛和首次提醒">

</details>

旧版没有铃铛时，请先保存编辑，关闭所有工作台标签页和应用窗口，再联网重新打开。使用在线版的安卓客户端无需为网页更新重装 APK。请保留应用数据。

## 工作台界面

- 总览与日程清单支持未来八周的高压周预警和按周筛选。
- 页脚集中显示同步状态。目标冲刺前台可编辑现有进度，后台可新增和删除进度，并用月历查看、填写航行笔记。
- 默认启动图是「紫色星辉」。单机和局域网 APK 会打包所选启动图，自定义品牌配置优先。

以下截图来自当前主线的浏览器本机版，使用虚构测试数据。

<img src="docs/screenshots/readme-desktop.png" alt="领航手记公开版桌面总览" width="600">
<img src="docs/screenshots/readme-mobile.png" alt="领航手记公开版手机总览" width="156">

[查看公开版默认启动图](static/brand/default/splash-violet.webp)

## 三种方案一眼看懂

| 方案 | 适合谁 | 外出或断网能不能用 | 手机怎么装最省事 |
| --- | --- | --- | --- |
| 1 · 单设备 | 只在一台手机或电脑记 | 首次加载并缓存后可离线，换设备用备份 | 安卓选离线 APK，iPhone 用 Safari 添加到主屏幕 |
| 2 · 免费双端同步 | 电脑＋安卓，出门各自记，回家合并 | 安卓和电脑可各自离线编辑；同 Wi-Fi 且电脑端在线会自动双向合并 | 安卓装专属 APK，再扫电脑端的配对码 |
| 3 · 云端同步 | 自备云服务器，跨网络也要同步 | 首次联网初始化，之后可断网编辑和恢复联网自动合并 | 安卓专属 APK，iPhone 用 Safari 添加到主屏幕 |

iPhone 想免费双端使用，可先实测同 Wi-Fi 下用 Safari 打开仍在运行的电脑端；需要独立离线选 1 加备份，需要跨网同步选 3。电脑可从 Chrome 或 Edge 安装桌面应用。单设备可直接试用[浏览器本机版](https://fushuyiliu.github.io/linghang-shouji-public/)。

## 五套界面风格

| 选项 | 看起来像什么 |
| --- | --- |
| 默认 · 星轨二次元杂志风 | 淡紫波点、城市剪影、暖金星芒和像素等级卡带，有游戏感 |
| A · 奶油墨绿杂志风 | 奶油米白、墨绿侧栏和宋体，像安静留白的纸质杂志 |
| B · 清爽 SaaS 风 | 浅灰白卡片、克制的蓝色和醒目粗数字，现代干练 |
| C · 粉色手账风 | 柔浅粉底、玫瑰粉圆角和小图标，像一本轻巧手账 |
| D · 深色仪表盘风 | 深蓝黑底、细边框和姜黄大数字，适合偏爱暗色的人 |

回复「默认」即可跳过。也可以给 Agent 发参考图定制界面，或单独更换应用图标和启动加载图。安卓可以选好外观，再打包、扫码安装。[外观设置](docs/THEME_CUSTOMIZATION.md) · [安卓安装与配对](docs/ANDROID_LAN_SYNC.md)

## 旧版没有更新中心时如何升级

> 帮我把领航手记更新到最新版。先备份并确认能恢复，保留我原来的数据、外观和入口。告诉我新版有什么变化，再问我要不要换外观或覆盖安装安卓包。

[升级流程](AGENTS.md#老用户无损升级)会核对原包签名和应用身份。工作台备份入口为「后台管理 → 备份与恢复 → 下载备份」。恢复会替换备份所含数据，先备份目标工作台。

## 开发与验收

[设计系统](DESIGN_SYSTEM.md) · [安装及服务器部署](docs/AGENT_INSTALL_NAVIGATOR.md) · [云端离线与部署](docs/CLOUD-OFFLINE.md) · [记账说明](docs/workbench-ledger-calendar.md)

安装 requirements.txt 中的 Python 依赖后，可运行以下检查。浏览器检查使用隔离测试数据。

~~~sh
python -m unittest discover -q
npm ci
npx playwright install chromium
npm run test:workbench
npm run test:lan-sync
~~~

浏览器测试默认使用仓库内 .venv。可用 WORKBENCH_PYTHON、WORKBENCH_CHROMIUM 指定解释器和浏览器，WORKBENCH_TEST_ROOT 指定工作台浏览器测试的临时目录。
