# 领航手记开发规则

接到安装请求，先按 [AGENTS.md 的安装任务规则](AGENTS.md) 和 [交互式安装导航](docs/AGENT_INSTALL_NAVIGATOR.md) 确认场景、设备和交付范围，再执行获确认的方案。

把外观作为可选的第四问。可选默认星轨二次元杂志风、A 奶油墨绿杂志风、B 清爽 SaaS 风、C 粉色手账风、D 深色仪表盘风，也可上传参考图或模板。用户跳过时沿用发行版默认的星轨主题、应用图标和启动加载图。按导航收尾，协助用户从手机主屏幕或电脑桌面图标打开。

先读 [AGENTS.md](AGENTS.md)。大学工作台的页面、动态板块、表单与按钮遵循 [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md)，优先复用星轨组件。动态前台渲染统一走 `static/workbench-blocks.js`。

用 `brand.config.json` 选择预置风格，个人资产走 `brand.local.json`。更新品牌图片后运行 `python scripts/apply_brand.py`。自定义界面参考 [主题定制规范](docs/THEME_CUSTOMIZATION.md)，在主题样式层落地。


## 安卓交付与离线同步

按照 [AGENTS.md](AGENTS.md) 先确认部署模式和个性化外观，再按 [安卓专项指南](docs/ANDROID_LAN_SYNC.md) 使用 `scripts/apply_brand.py`、`scripts/build_android_apk.py` 和 `scripts/serve_apk.py`。方案二仅在回到同一 Wi-Fi 时双向合并，手机与电脑平时各自可编辑。iPhone 使用 HTTPS PWA。环境不足时走轻量 SDK 安装或用户 Fork 的 Actions，升级前备份并复用应用 ID 与原签名。
