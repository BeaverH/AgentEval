# AgentEval · Recording Mode

在仓库根目录使用 Node.js 22+，沿用 web/node_modules。开发服务仅监听本机。已运行时直接访问下方链接。

```powershell
node recording_mode/check.mjs
node recording_mode/start.mjs
```

独立端口 18083。直接挂载 V2 Mock 的 DemoNmgrApp。默认不渲染环境横幅、V3 跳转、Workbench 和 Reset demo。录制时业务状态和 Measure 反馈仅在当前页面内存中变化，刷新回到指定场景，重新打开下方链接可同时恢复镜头位置。原本的 18082 不读取录制数据。录制模式是拍摄辅助功能，角色通过 URL 选择，不提供真实鉴权。

## 选镜头

| 场景 | 入口 |
|---|---|
| 初始工作台 | [User Dashboard](http://127.0.0.1:18083/?role=user&scene=start&clicks=1) |
| 新建表单前 | [Guardrails](http://127.0.0.1:18083/?role=user&scene=start&clicks=1#Guardrail/repository/) |
| 提交业务需求后 | [Draft](http://127.0.0.1:18083/?role=user&scene=guardrail-submitted) |
| 评测已完成 | [User 评测详情](http://127.0.0.1:18083/?role=user&scene=guardrail-passed&clicks=1) |
| 等待审批 | [User 等待](http://127.0.0.1:18083/?role=user&scene=guardrail-signoff) · [Approver 审核](http://127.0.0.1:18083/?role=approver&scene=guardrail-signoff) |
| 部署完成 | [Deployed](http://127.0.0.1:18083/?role=user&scene=guardrail-deployed) |
| Profile 草稿 | [Draft](http://127.0.0.1:18083/?role=user&scene=profile-draft) |
| Profile 申请评测 | [Evaluation ready](http://127.0.0.1:18083/?role=user&scene=profile-requested) |
| Profile 评测完成 | [Evaluation passed](http://127.0.0.1:18083/?role=user&scene=profile-passed) |
| Profile 审批 | [User 等待](http://127.0.0.1:18083/?role=user&scene=profile-signoff) · [Approver 审核](http://127.0.0.1:18083/?role=approver&scene=profile-signoff) |
| Profile 已生效 | [Active](http://127.0.0.1:18083/?role=user&scene=profile-active) |

- 用 role=user 或 role=approver 固定机位。演示身份沿用 V2 工作台的 Yann GUO 和 Feng ZONG。
- 加 &list=1 打开对应列表。显式 # 路由优先，重录请使用完整链接，避免保留旧的详情 ID。
- 加 &clicks=1 启用红色点击提示。加 &traffic=1 开启 Measure 模拟流量。默认关闭二者。
- 每次打开场景会重新生成相同的业务内容和状态。时间戳与运行 ID 会更新，转场时避免放大这些字段。
- 录制前等页面、字体、图标稳定。仅录网页内容，开场注明演示数据。录制工具与成片另行制作。
- ui/scenes.ts 控制业务内容和审批节点，ui/main.tsx 控制独立入口与镜头定位，ui/recording.css 控制录制样式。现有 NMGR 中的 app.tsx、shell.tsx、demo-storage.ts 和 measure/measure.tsx 只为录制入口提供可选的隔离开关。


## 教学视频目录

[通用制作说明](PROMPT.md) 与每条视频的业务分镜分开维护。制作时同时指定 PROMPT.md 和对应的分镜文件。

| 编号 | 分镜 | 项目目录 |
|---|---|---|
| 01 | [Control Unit User — Create & Configure Guardrail](01-storyboard.md) | [01-User-Guardrail](01-User-Guardrail/Full/README.md) |
| 02 | [待定](02-storyboard.md) | [02-Pending](02-Pending/) |
| 03 | [待定](03-storyboard.md) | [03-Pending](03-Pending/) |
| 04 | [待定](04-storyboard.md) | [04-Pending](04-Pending/) |

[shared](shared/README.md) 放跨视频复用的工具和素材。Pending 目录在选题确定后、创建工程前改名，并同步本表和对应分镜。已有工程引用的文件留在原路径。
