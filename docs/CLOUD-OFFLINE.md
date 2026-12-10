# 方案 3 云端离线与部署

在新设备上，先用临时链接绑定并联网打开一次，等页脚显示 SYNCED。之后可以断网冷启动和编辑。手机、电脑或同一浏览器的多个标签恢复在线后会自动合并。主机名或端口变更后，新地址需要单独初始化。

首次初始化只读服务器数据，空设备不会覆盖现有记录。删除保留墓碑，同一批次重试不会重复写入。跨账号、数据库恢复或窗口过期时，已暂存的修改可从绑定设备对话框导出。遇到重新绑定提示时保留应用数据，以免丢失仍未同步的编辑。

## 构建与开启

使用公开仓现有 Node 与 Python 环境，在仓库根目录执行。先通过现有备份流程保存服务端数据库。默认品牌和五套主题均来自当前公开仓。

```sh
npm run build:static -- dist-server --server
WORKBENCH_CLOUD_CLIENT=1 WORKBENCH_CLOUD_WRITES=1 \
  python app.py --data ./data --static-dir ./dist-server/static --secure-cookie
```

服务端通过已有 HTTPS 反向代理对外提供服务。将两个开关写入所用进程管理器的环境设置。默认值为 0；本机及局域网模式照旧。自定义品牌部署时，用同一份品牌配置运行构建和 Python 服务，并按需在构建命令加入 `--private-brand`。更新品牌或静态文件后应重新构建整套资源。

启动后检查 `/api/health`，再检查 `/workbench-shell.json` 已启用且版本与 `/sw.js` 中的版本一致。服务端提供的清单涵盖完整资源哈希。Worker 只有在整套资源验证通过后才切换，已进入离线模式的页面会等到旧标签关闭。首次从兼容 Worker 升级时可在校验完成后接管，浏览器无需刷新正在编辑的页面。

## 暂停与回退

暂时暂停合并写入时，将 `WORKBENCH_CLOUD_WRITES` 设为 0 后重启服务。客户端会保留待同步修改。要退出离线客户端模式，先同步在线设备并导出无法合并的修改，再将两个开关设为 0 并切换回已备份的静态构建。浏览器站点数据和安卓应用数据应保留。需要恢复数据库时同时保留恢复前的副本，以便核查恢复前的修改。

## 自动化验证

```sh
python -m unittest -v test_workbench test_lan_sync test_cloud_sync
npm run test:workbench
npm run test:lan-sync
npm run test:cloud
```
