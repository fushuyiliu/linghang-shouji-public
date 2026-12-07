# 离线双端同步与安卓打包

## 选模式，再确认外观

| 模式 | Android | iPhone |
| --- | --- | --- |
| 方案一 `local` | 离线 APK，所有数据保存在这台设备 | Safari 从 HTTPS 入口「添加到主屏幕」，单设备离线使用 |
| 方案二 `lan-sync` | 手机 APK 和电脑工作台各自可打开和编辑，同一 Wi-Fi 且电脑服务在线时自动双向合并 | iOS 不支持 APK，Safari PWA 无法可靠跨源访问局域网 HTTP。可实测同 Wi-Fi 浏览器访问电脑端，需电脑端在线；需要独立离线选方案一，需要跨网同步选方案三 |
| 方案三 `cloud` | APK 通过 HTTPS 打开自己的服务器 | Safari HTTPS PWA，按现有设备绑定流程同步 |

先确认预置星轨 / A–D 或参考图自定义、应用名称、图标和加载图，再修改 `brand.local.json` 和私有素材，运行 `python scripts/apply_brand.py`。公开定制使用 Fork 的 `brand.config.json` 和公开素材，运行 `python scripts/apply_brand.py --public`。Android 原生启动动画采用系统 SplashScreen 的图标区域。进入工作台前仍可显示配置好的完整加载图。

## 方案二配对与恢复

1. 用现有 [电脑启动方法](AGENT_INSTALL_NAVIGATOR.md#方案二--离线优先--同-wi-fi-双向同步) 启动本机服务并用终端一次性链接绑定这台电脑。
2. Android 安装 `lan-sync` 包，从「跨端同 Wi-Fi 同步」打开「连接电脑」，优先点「扫码配对电脑」，扫描电脑「绑定设备 → 手机同 Wi-Fi 配对」里的二维码。相机不可用时点「从相册识别二维码」选择截图，也可以展开「手动粘贴配对码」。首次同步完成后才确认并保存配对。暂未连上时可重试连接，或放弃并重新扫码。
3. 已配对的 App 打开、回前台、网络变化或点击页脚状态时会尝试同步。IP 改变时也会尝试电脑的 `.local` 名称。路由器或电脑未提供 mDNS 时，从电脑重新扫码。
4. 电脑顶栏显示「本机模式 / 同步中 / 已同步 / 手机离线（或待手机同步）」。手机在线且版本对齐时，两端页脚均为 `SYNCED`。断网后，手机无法连接、电脑心跳超时，各自显示 `OFFLINE`。手机顶栏也可直接查看状态。未配对时为 `LOCAL`，合并期间为 `SYNCING`。离线时两端继续在本机编辑，回到同一 Wi-Fi 后再同步。
5. 同步覆盖工作台数据。历史归档列表继续使用全量 JSON 备份导入导出，格式兼容旧备份。不同条目或字段的独立编辑可以合并，同字段冲突取较新的设备时间，时间相同时以电脑值为准。删除记录参与同步，经验值按任务槽位和签到日期计算。
6. 在电脑配对弹窗展开「同步前自动备份」。电脑保留最近 5 份，其中新记录显示时间和记账、日程摘要。点「回滚到此备份」并确认，电脑会先保存一份「回滚前自动备份」，再恢复所选数据。

配对码具有读写工作台的权限，只给自己的设备。LAN 接口只在本机局域网启动器启用，使用可信 Wi-Fi，给 Windows 防火墙的实际端口放行专用网络。不同网络之间不做实时同步。APK 默认无需预填凭据，私有包可用 `--pair-file .local/lan-pair.json`，包含凭据的 APK 不要发给其他人。

## 本机打包和扫码

在仓库根目录安装 `requirements.txt`，准备 Node.js 22、JDK 17、Android SDK 34 和 Build Tools 34.0.0。通过 `--java-home` 和 `--sdk` 可指定自选磁盘路径。以下命令完成后输出 `dist-apk/领航手记-定制版.apk`。

```sh
python scripts/build_android_apk.py --mode local --serve
python scripts/build_android_apk.py --mode lan-sync --serve
python scripts/build_android_apk.py --mode cloud --server-url https://your-domain.example --serve
```

缺 Android SDK 的电脑可用 `--install-sdk`。脚本使用 Google 官方命令行工具和校验值，只安装所需组件。若已阅读并同意 Android SDK 条款，可加 `--accept-sdk-licenses`。Gradle 下载慢时可加 `--mirror cn`，使用华为云 Gradle 分发镜像和阿里云 Maven 镜像。电脑无 JDK/SDK 且不希望安装时，走下文 Fork Actions。已经有包时也可以单独开下载页。

```sh
python scripts/serve_apk.py dist-apk/领航手记-定制版.apk
```

电脑和手机连在同一 Wi-Fi。扫描终端二维码，下载 APK 后按安卓提示允许当前浏览器安装。首次打包会固定 `.local/android-signing.keystore` 和对应密码文件。把两份文件离线备份。扫码下载页与工作台配对码是两个入口。预填配对的私有包先实测连通再交付。升级时保留 **相同 application ID、签名、运行模式和 WebView 本地存储地址**，并提高 versionCode。2.8.3 是工作台版本，APK 的版本码由构建参数 --version-code 控制。异签名旧包或旧壳存储地址不同，先导出 JSON，再由用户选择迁移方式。

## GitHub Actions 云打包

在自己的 Fork 配好公开品牌素材。工作流会读取 Fork 中的 `brand.config.json`，私有定制素材应放在私有仓库或走本地打包。首次使用前，在 Fork 的 Actions secrets 配置 `ANDROID_KEYSTORE_BASE64` 和 `ANDROID_KEYSTORE_PASSWORD`。用同一份专属密钥，公有 Fork 的工作流产物会按仓库可见范围提供下载。用本机生成的密钥可实现本地包和云包相互覆盖升级。没有本机 JDK 时，可在自己控制的私有云终端使用 JDK 17 运行 `python scripts/build_android_apk.py --mode local --signing-only`，只生成密钥，无需安装 SDK。把密钥和密码安全备份后再配置 Secrets。不要把它们作为 Artifact 上传。

打开 Actions → **Build customized Android APK** → Run workflow，选择模式与应用 ID，云端模式另填 HTTPS 地址。任务结束后下载 `navigator-android-apk` Artifact 并解压，再用上面的扫码脚本发到手机。冷缓存构建耗时受网络与 Runner 影响。

只校验配置时，可执行 `python scripts/prepare_android_apk.py --mode lan-sync --public --output .local/android-preview`，输出目录需为空。这个命令生成工程，签名包由 build 脚本产出。
