# Demo Recording

给 OBS 传入一个网页链接或 HTML 文件和指定尺寸。工具打开页面交互窗口，把页面视口、OBS 画布和输出设成相同的宽高。录制由你手动开始。

## 使用

需要 Windows、Node.js 22+ 和 OBS Studio 32。在任意项目目录中执行，示例中的 `D:\Projects\demo-recording` 换成你本机的工具仓库路径。脚本使用 Node.js 自带模块。

```powershell
node "D:\Projects\demo-recording\record.cjs" "demo/index.html" --size 2880x1800
node "D:\Projects\demo-recording\record.cjs" "http://127.0.0.1:2027/demo/" --size 1920x1080
node "D:\Projects\demo-recording\record.cjs" "file:///D:/Projects/MyDemo/index.html" --size screen-16:9
```

- 相对路径以运行命令时的项目目录为准。依赖开发服务器的页面先启动该项目的服务，再传入服务 URL。
- 指定尺寸时使用原样的宽高。支持 `2880x1800`、`2880×1800` 或 `2880*1800`，默认 1920×1080。
- `screen-16:9` 按主屏物理像素计算能容纳的最大 16:9 尺寸。2880×1800 的屏幕对应 2880×1620。

## 录制

1. 等 OBS 打开「交互」窗口。在交互窗口中点击、滚动和输入。
2. 点击 OBS 的「开始录制」，或在交互窗口按 **Ctrl+Shift+F9**。完成后点击「停止录制」，或按 **Ctrl+Shift+F10**。
3. 视频保存到 Windows「视频」下的 `Demo Recordings`。格式为 H.264、30 fps、混合 MP4。Intel 显卡使用 Quick Sync ICQ 22，其他机器使用 x264 CRF 22。文件大小随时长和画面变化量而变。

OBS 浏览器源录制页面画面及页面音频。交互窗口使用独立的浏览器会话。系统鼠标和浏览器原生弹窗不会进入视频，页面自行绘制的指针、点击反馈和弹层会被录入。

工具通过 `%LOCALAPPDATA%\DemoRecording\portable` 使用独立的 OBS 配置。OBS 安装在自定义目录时，用 `DEMO_OBS_ROOT` 指定包含 `bin`、`data` 和 `obs-plugins` 的目录。工具从本机连接 OBS WebSocket，并使用首次运行生成的密码认证。

需要集成项目自己的预览服务时，可在 Node.js 中调用 `require("./record.cjs").run({ resolveLocalUrl })`。`resolveLocalUrl` 接收已验证的本地 HTML 绝对路径，可以返回预览链接。返回空值时由 OBS 直接打开本地文件。
