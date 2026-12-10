# 品牌与主题定制规范

本页供维护者和安装 Agent 使用。外观由仓库配置、品牌资产和主题 CSS 管理。用户只上传图标或加载图时，另一项沿用内置素材。公开版内置紫色星辉启动图。单机和局域网 APK 将所选品牌的启动图打进网页资源包，云端模式沿用所连接站点的品牌配置。

## 品牌配置

`brand.config.json` 是发行版默认配置。服务器会读取根目录可选的 `brand.local.json`。本地文件可只写改变的字段，`loadingSplash` 按字段合并。部署前先确认哪些品牌图片可以由目标站点访客访问。

| 字段 | 说明 |
| --- | --- |
| `appName` | 应用名，用于标题、PWA 名称、左上角和桌面快捷方式。 |
| `workspaceSubtitle` | 工作台副标题，用在顶部和加载画面。 |
| `icon` | 主图路径。用方形 PNG 效果最佳，建议 512×512 或更大，主体居中。 |
| `syncTopLeftLogo` | 默认 `true`，左上角共用 PWA 的 192 像素图。 |
| `topLeftLogo` | 同步设为 `false` 时指定独立标志。留空继续使用主图。 |
| `loadingSplash.image` | 加载图路径。设置为 `null` 时只显示主题星轨动画。找不到图或图片无法解码时也会使用星轨动画。 |
| `loadingSplash.message` | 加载提示。 |
| `loadingSplash.delayMs` / `minVisibleMs` | 两个字段可用 0–5000 的整数。默认为等待 300 毫秒后显示，显示后至少停留 450 毫秒。 |
| `theme` | 预置主题名称或自定义主题文件名，不带扩展名。编辑器可通过 [配置 schema](../brand.config.schema.json) 提示预置值。 |

安装前第三问可选默认星轨二次元杂志风（`star-rail`）、A 奶油墨绿杂志风（`cream-forest`）、B 清爽 SaaS 风（`clean-saas`）、C 粉色手账风（`pink-journal`）、D 深色仪表盘风（`dark-dashboard`），也可以上传参考图或模板。

把图片放在 `static/brand/` 下，文件名用英文、数字、短横线或下划线。个人素材放入已忽略的 `static/brand/local/`。启动图建议使用 WebP 或 PNG，保持主体居中，过渡层会以圆角方形裁切。以下是 `brand.local.json` 示例。

```json
{
  "icon": "static/brand/local/my-icon.png",
  "loadingSplash": { "image": "static/brand/local/my-splash.webp" },
  "theme": "cream-forest"
}
```

修改图后用装有 Pillow 的 Python 运行 `python scripts/apply_brand.py`。Windows 可用 `.venv/Scripts/python.exe scripts/apply_brand.py`，macOS 与 Linux 可用 `.venv/bin/python scripts/apply_brand.py`。同步公开资产使用 `python scripts/apply_brand.py --public`。脚本会在同目录按源图文件名派生多尺寸 favicon、192 和 512 像素 PWA 图、512 像素 maskable 图及 180 像素 Apple Touch 图。

普通 `npm run build:static` 构建公开品牌。使用本地覆写的私有静态包运行 `npm run build:static -- dist-private --private-brand`。切换配置如果改变了构建文件名，请选新的空输出目录。服务器版刷新后读取配置。浏览器和系统可能保留已经安装的图标，复查时可用全新浏览器配置，用户需要时可重新安装。

## 按参考图新增主题

1. 从参考图识别画布与侧栏、横幅、卡面、标题、控件状态、字号层级和装饰。检查手机宽度的阅读顺序与信息密度。
2. 从最接近的预置主题复制一份到 `static/themes/custom.css`。个人专用主题放到 `static/themes/local/custom.css`。把选择器改成 `:root[data-theme="custom"]`。首行使用单行 JSON 注释，两个颜色都用六位十六进制。加载器会将它们用于浏览器主题色和 PWA 清单。从 A 到 D 复制时保留对 `/static/themes/preset-base.css` 的导入。复制到个人目录后，按需更新贴纸等相对路径。
3. 使用下表变量改变共享视觉。组件的业务逻辑、存储和备份格式继续沿用。应用品牌并验收后，再构建安卓包或生成桌面图标。新 CSS 用于共用视觉规则，在共享组件上检查后再扩展。
4. 将 `theme` 设成 `custom`。服务器可直接刷新，静态版重新构建。

```css
/* {"themeColor":"#f3eedf","backgroundColor":"#f3eedf"} */
:root[data-theme="custom"] {
  --wb-canvas: #f3eedf;
  --wb-canvas-pattern: none;
  --wb-corner-visibility: hidden;
  --wb-city-visibility: hidden;
  --wb-orbit-visibility: hidden;
  --wb-calendar-decoration: hidden;
}
```

## 可覆写变量

各预置主题、[默认 Token](../static/themes/tokens.css) 和 [A 到 D 的共用样式](../static/themes/preset-base.css) 可用于核对变量。共用样式会隐藏星轨波点、城市剪影、轨道和角饰，并把卡片标题放回卡面。内部 `--star-*` 保留默认主题精确色值。

| 用途 | 语义变量 |
| --- | --- |
| 亮暗、画布、点阵、侧栏 | `--wb-color-scheme`、`--wb-canvas`、`--wb-canvas-pattern`、`--wb-canvas-pattern-size`、`--wb-sidebar`、`--wb-sidebar-line` |
| A 到 D 的排版和强调 | `--wb-heading-family`、`--wb-sidebar-ink`、`--wb-sidebar-muted`、`--wb-sidebar-hover`、`--wb-sidebar-active`、`--wb-sidebar-active-ink`、`--wb-sidebar-icon`、`--wb-sidebar-active-icon`、`--wb-primary-fill`、`--wb-primary-ink`、`--wb-key-ink` |
| 文字与状态 | `--sr-ink`、`--sr-muted`、`--sr-accent`、`--wb-accent-ink`、`--wb-subtle-ink`、`--wb-on-accent`、`--wb-danger-ink`、`--wb-danger-surface`、`--wb-danger-accent`、`--wb-success-ink`、`--wb-success-surface` |
| 背景与控件 | `--wb-surface`、`--wb-well`、`--wb-input`、`--wb-line`、`--wb-strong-line`、`--wb-focus`、`--wb-accent`、`--sr-control-line`、`--sr-gradient`、`--wb-shadow-color`、`--wb-edge-glint`、`--wb-text-shadow` |
| 卡面与主线强调 | `--wb-card-surface`、`--wb-card-border`、`--wb-card-radius`、`--wb-card-shadow`、`--wb-card-bottom`、`--wb-card-compact-bottom`、`--wb-card-dense-bottom`、`--wb-quest-surface`、`--wb-experience-surface` |
| 卡片标题与弹窗 | `--wb-title-position`、`--wb-title-inset`、`--wb-title-margin`、`--wb-title-padding`、`--wb-title-background`、`--wb-title-ink`、`--wb-title-border-radius`、`--wb-title-icon-display`、`--wb-dialog-scrim` |
| 横幅与课表 | `--wb-banner-background`、`--wb-timetable-banner`、`--wb-banner-border`、`--wb-banner-ink`、`--wb-banner-muted`、`--wb-banner-highlight`、`--wb-banner-divider`、`--wb-banner-overlay`、`--wb-banner-shadow` |
| 星轨日历与记账 | `--wb-calendar-banner`、`--wb-calendar-compact-banner`、`--wb-calendar-muted`、`--wb-calendar-selection`、`--wb-calendar-cross`、`--wb-calendar-gold`、`--wb-calendar-done`、`--wb-calendar-makeup`、`--wb-calendar-outside-opacity`、`--wb-amount-ink`、`--wb-amount-surface` |
| 卡带与进度 | `--wb-experience-ink`、`--wb-cartridge-accent`、`--wb-cartridge-light`、`--wb-cartridge-outline`、`--wb-meter-track`、`--wb-meter-highlight` |
| 城市、星芒与轨道 | `--wb-city-visibility`、`--wb-corner-visibility`、`--wb-orbit-visibility`、`--wb-calendar-decoration`（`visible` / `hidden`）、`--wb-city-shadow`、`--wb-city-glow`、`--wb-amber`、`--wb-lemon`、`--wb-decoration-cross`、`--wb-decor` |
| 启动加载层 | `--wb-launch-background`、`--wb-launch-ink`、`--wb-launch-line`、`--wb-launch-glow`、`--wb-launch-accent` |

普通正文、输入值、日期、金额和按钮文字与实际背板至少达到 4.5∶1，大字、焦点轮廓与必要控件边界至少达到 3∶1。渐变和半透明表面需检查对比度最低的区域。亮暗主题分别验证原生控件、占位字、禁用项、悬停和选中态。签到、补打卡和预算超额也应保留文字或可访问名称区分。

## 双端验收

- 用隔离数据，在 1440×900 与 390×844 核对总览、目标堆叠、主线、像素卡带、每日记录、日期选择器、日程、课表、看板、记账与后台。打开编辑弹窗、切月、选中日历日期，检查账目、输入框、按钮和焦点。
- 用临时图片重跑 `apply_brand.py`，核对 favicon、PWA 清单、Apple Touch 和左上角标志加载的 URL。慢请求下应出现配置的过渡图，数据就绪后平滑退场。快请求下不出现加载层。把加载图设为 `null` 或用无效图片验证星轨回退。
- 用 `python -m unittest -q test_workbench` 和 `npm run test:workbench` 检查 server / local 与 JSON 双向备份迁移。安装后再从目标系统的桌面或主屏幕图标打开一次，核对窗口和设备绑定。

## Private 与 Public 同步

1. 个人仓库先保存本地覆写及素材到 `brand.local.json`、`static/brand/local/`、`static/themes/local/`，保留各自的线上数据目录和服务配置。确认这些路径仍被 Git 忽略。
2. 同步功能时逐项审查差异，将共享代码、Token、预置主题、测试及文档合并到目标仓库。私有仓库已有旧版归档页面时，仅将工作台分支接入品牌解析和工作台 Service Worker。归档继续走原入口。
3. 公开发布使用独立干净的 checkout，检查 `git status --short`、`git diff --cached --name-only` 和 `git status --short --ignored`，确认没有私人素材、域名、数据库或导出。运行普通静态构建，并从发布产物核对应用名称、清单、图标和默认主题。私有静态产物用独立输出目录和目标站点。
