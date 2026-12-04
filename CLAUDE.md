# 领航手记协作入口

安装先读 [AGENTS.md 的三问](AGENTS.md#安装前先问)，确认后按[安装执行手册](docs/AGENT_INSTALL_NAVIGATOR.md)操作。已有工作台按[老用户无损升级](AGENTS.md#老用户无损升级)处理。

页面、动态板块、表单和按钮遵循 [设计系统](DESIGN_SYSTEM.md)，优先复用星轨组件。动态前台渲染统一使用 static/workbench-blocks.js。

品牌配置、个人素材和 Private/Public 隔离遵循[主题定制规范](docs/THEME_CUSTOMIZATION.md)。参考图定制在主题样式层完成，保持组件行为与数据兼容。

## 移动端触控防回归铁律

- 遵循 [设计系统的触控规则](DESIGN_SYSTEM.md#移动端触控防回归铁律)。新交互复用全局触控默认样式和原生按钮，浮层外部关闭监听排除触发器。
