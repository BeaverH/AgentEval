# V2 Mock 静态版

页面地址 https://beaverh.github.io/guradrail_frontend_design/

日常修改仍在 web/apps/control/src/features/nmgr 下完成。此入口只加载 DemoNmgrApp，保留角色切换和本地数据，省去真实 V3 入口。构建使用当前工作区，包含尚未提交的 UI 改动。公开发布前请确认内置示例可公开，勿加入内部资料或密钥。

- 本地构建。在 AgentEval 根目录运行 node web/pages-mock/build.mjs，检查 .artifacts/pages/guradrail_frontend_design/index.html。
- 公开发布。双击 Publish.cmd，或在根目录执行 .\web\pages-mock\publish.ps1。脚本会构建并只推送 Pages 仓库的 guradrail_frontend_design/index.html。不要手改生成文件。
- 依赖。使用现有 web/node_modules、Node.js 和 Git。新机器首次使用时在 web 目录运行 npm ci，并准备好 D:\code\BeaverH.github.io 的 main 分支及推送权限。
- 发布后等待 GitHub Pages 部署完成。若 Git push 中断，先检查 Pages 仓库的 git status 和 git log，确认只有预期提交再重试推送。
- 演示数据只保存在当前浏览器中。请在同一浏览器切换角色演示流程，不同用户之间不会同步。
