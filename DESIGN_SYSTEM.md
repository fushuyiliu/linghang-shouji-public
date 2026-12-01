# 领航手记星轨设计系统

大学工作台的新页面、板块和功能优先复用本设计系统。共享画布、横幅、卡片、按钮、标签和表单控件的样式集中在 `static/star-rail.css`。业务样式放在 `static/dashboard.css` 或对应模块，禁止复制组件皮肤到各页面。

## 组件

| 名称 | 用法 |
| --- | --- |
| `AppLayout` | `static/workbench.html` 中唯一的 `.sr-layout`。统一渲染侧栏、顶部设备和同步栏、紫粉雾面与 16px 波点、反馈区及星轨页脚。页面渲染器只更新 `#content` |
| `StarRailBanner` | 接收 `title`，可选 `kicker`、`description`、`action`、`aside` 和标题旁的 `titleAction`。每页以一个主横幅介绍主题或目标。已有页面一级标题时传 `subheading: true` |
| `StarRailCard` | 必传 `title`、`children`。标题会生成带暖黄星芒的深紫骑缝胶囊。可用 `intro` 放第一行副标题，`action` 放内右上角操作，组件会把两者对齐 |
| `StarRailButton` | 接收文本及 `variant: 'primary' \| 'secondary' \| 'ghost'`。主要操作用深紫渐变，普通操作用浅紫底，辅助或危险操作用文字样式。用 `data` 接现有事件委托，支持禁用和按下状态。静态 HTML 表单按钮直接使用同一组 `.sr-button` 变体类 |
| `StarRailBadge` | 使用同三个变体渲染非交互标签。骑缝标题固定使用深紫款，行内分类优先用浅紫款 |
| `StarRailDialog / Field` | 原生 `dialog.sr-dialog` 与 `label.sr-field`。保存、关闭和其他操作沿用按钮体系，保留原生焦点、键盘和表单校验 |
| `StarRailCalendar` | `static/star-rail-calendar.js` 中的公共月历。接收已选日期、当天日期和可选状态回调，供记录浏览与日期表单共用 |
| `StarRailDatePicker` | 公共日期表单。接收字段名、标签、初始值及 `required`，确认才把 `YYYY-MM-DD` 写回表单。静态或脚本创建的日期字段可使用 `readonly data-star-rail-date` 接入同一选择器 |

## 组合规则

- 卡片通过 `silhouetteVariant: 'left' | 'right' | 'none'` 选择城市剪影方向。默认 `left`，相邻卡片可用 `right` 翻转。只有空间或功能确实需要时才用 `none`，保留紫雾背景。
- `showOrnaments` 默认为 `true`。点缀放在边框，操作在内容区，装饰层不参与点击和可访问名称。后台、密集表单和长表格用 `dense: true`，剪影底部实际透明度约 0.136。矮卡可用 `compact: true`。
- 多卡片使用 `.wb-grid.wb-section-grid` 或 `.wb-stack.wb-section-grid`。竖向间距 28px。避免把操作挪回卡底或边框线。
- 可见文本属性传原始文本，由组件转义。HTML 插槽仅接收代码生成的可信片段。插入用户填写的名称、备注、属性值时用 `esc`。
- 保留键盘焦点、按钮语义和移动端阅读顺序。常规文字对比度目标为 4.5∶1，大字为 3∶1。强制颜色模式下收起装饰。
- 全站日期选择统一走 `StarRailDatePicker`，嵌入式月份视图使用 `StarRailCalendar`，禁止新增原生日期输入框。日期值继续使用 `YYYY-MM-DD`，可选字段清空后提交空字符串。

## 动态板块

后台创建的目标、日程、习惯、课表、看板和记账均通过 `static/workbench-blocks.js` 的 `renderBlock(block, calendar, view)` 渲染。各类型使用公共横幅、卡片和按钮。课表的周网格、手机时间轴和后台表单布局在 `static/workbench-timetable.js` 和 `static/workbench-timetable.css`，临时预览状态由当前页面管理。

### 看板与记账

- 看板和记账共用 `static/workbench-planning.js` 和 `static/workbench-planning.css` 的业务布局。横幅、按钮、卡面与装饰沿用日程和目标板块的公共样式。账本的月份切换在嵌入式月历内，「编辑板块」留在横幅。
- 看板在单张星轨卡内使用横向滚动列槽，按配置顺序展示列和计数。手机端在同一容器内滑动浏览。缺失或已移除的原列通过「未归类」保留可见性，后台编辑显示原列名。日期和备注都存在时才插入间隔点。
- 总览、前台账本和后台填写复用 `LedgerEntryForm`。总览「快速记账」只呈现录入表单和当月支出入口，嵌入式 `StarRailCalendar` 与日流水放在账本和后台填写页。日期、类别、内容、金额在手机排为 2×2，在宽屏使用横排。账本历史月切换默认落在月末，选中某一天后新增账目沿用该日。金额按整数分存取，类别从配置读取，编辑时允许保留已移除的旧类别。
- 月历顶栏使用紧凑绯红星轨，日期微标显示当日金额。桌面账目记录区按 42∶58 分栏，手机顺序堆叠并可收起月历。当日明细单独滚动，行内省略日期，长内容和类别保留完整悬停提示。后台预算与类别用淡紫虚线分隔，类别逐项显示为胶囊。
- 紧凑月历使用专用横幅星轨作装饰。桌面和手机均保留弧线、暖金星点和轨道圆点，装饰位于月份与金额之间的背景层，避开操作控件。
- 看板卡片和账目的日期统一走 `StarRailDatePicker`。看板列和记账类别的配置支持顿号及中英文逗号。两种板块随现有版本化数据同步与备份，无须迁移旧数据。

七日轨与连续天数都由实际每日三件事计算。周内完成某天并不等同于当前连续天数。历史记录、遥测和实际用户数据在测试中使用不同数据库，示例日期与完成状态只在隔离验收环境生成。
