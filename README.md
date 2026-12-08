# Demo Recording

给 OBS 传入一个网页链接或 HTML 文件和指定尺寸。工具打开页面交互窗口，把页面视口、OBS 画布和输出设成相同的宽高。录制由你手动开始。

## 环境依赖

- Windows 桌面环境，系统自带的 Windows PowerShell（`powershell.exe`）可用。
- Node.js 22 或更高版本。可用 `node --version` 检查。代码只使用 Node.js 内置模块，克隆后即可运行。
- OBS Studio 32 的 Windows 64 位标准安装，包含内置的浏览器源（Browser Source）和 OBS WebSocket。本机验证版本为 OBS 32.2.2、Node.js 24.14.0。

默认从 Windows 的 Program Files 目录查找 OBS。自定义安装位置时，在当前 PowerShell 中将 `DEMO_OBS_ROOT` 设为包含 `bin`、`data` 和 `obs-plugins` 的安装根目录。首次运行会在 `%LOCALAPPDATA%\DemoRecording\portable` 创建独立配置并生成 OBS WebSocket 认证密码。

## 提示词模板

在目标项目的 Codex 会话中使用。将工具路径替换为此仓库在你电脑上的实际位置。

```text
请用 D:\Projects\demo-recording\record.cjs 帮我准备 OBS 录屏。
要录的页面是 <网页链接或 HTML 文件路径>。
录制尺寸是 <宽×高，或按本机主屏取最大 16:9>。
请打开页面交互窗口并配置好 OBS，等我手动点「开始录制」。
```

- **项目内的 HTML**「用 `D:\Projects\demo-recording\record.cjs` 准备录制 `demo/index.html`，尺寸 2880×1800，等我手动开录。」
- **项目预览地址**「用 `D:\Projects\demo-recording\record.cjs` 准备录制 `http://localhost:5173/demo`，按本机主屏取最大 16:9，等我手动开录。」

## 命令行

在目标项目目录执行，示例中的 `D:\Projects\demo-recording` 换成工具仓库的实际路径。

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

## 项目集成

需要集成项目自己的预览服务时，可在 Node.js 中调用 `require("./record.cjs").run({ resolveLocalUrl })`。`resolveLocalUrl` 接收已验证的本地 HTML 绝对路径，可以返回预览链接。返回空值时由 OBS 直接打开本地文件。
