# Demo Recording

提供网页链接或 HTML 文件，工具会准备好录制画面。默认使用 Chrome 设备工具栏和 Windows 截图工具。需要固定 MP4 输出尺寸时，使用 OBS 备选流程。两条流程都由你手动开始和停止录制。

## 首选流程 · Chrome 和 Windows 截图工具

### 环境准备

1. 使用 Windows 11，安装或更新 Windows 截图工具（Snipping Tool）。按 **Win+Shift+R** 可以检查当前版本是否提供区域录制。
2. 在截图工具的设置里开启录屏自动保存，使用默认位置「视频 → Screen Recordings」。
3. 安装 Google Chrome 和 Node.js 22 或更高版本。如果 Chrome 装在自定义位置，把 `DEMO_CHROME_EXE` 设为 `chrome.exe` 的完整路径。
4. 下载并解压本仓库，记下 `record.cjs` 的完整路径。在目标项目的 Codex 会话中发送下面的提示词。HTML 相对路径以目标项目为准。页面依赖开发服务时，可以提供预览 URL，或让 Codex 按项目已有方式启动。

### 提示词模板

```text
请用 D:\Projects\demo-recording\record.cjs 准备录屏。
页面是 <网页链接或 HTML 文件路径>。
Chrome 视口尺寸是 1920×1080。
用 Chrome 设备工具栏尽量放大等比显示，用 Windows 截图工具框选页面。
校验选区四边和宽高比，打开保存目录，等我手动点「开始」。
```

### 录制

1. 工具先打开默认保存目录，再启动专用 Chrome 会话，将 DevTools 移到独立窗口，为网页腾出可用空间。设备工具栏按指定视口尺寸和当前显示缩放，选取尽可能大的等比显示比例。
2. 工具测量 Chrome 内容区的物理像素边界，在截图工具中框选，并读回选区四边和宽高检查。终端显示 `Verified Snipping Tool selection` 后，在截图工具中点 **开始**。录制期间保持 Chrome 的位置和缩放，需要录页面声音时检查截图工具工具栏的系统音频开关。
3. 点 **停止**，到先前打开的「视频 → Screen Recordings」找 MP4。若自动保存已关闭，在截图工具的录制预览中点 **另存为**。下次录制前关闭本工具打开的 Chrome 和 DevTools 窗口。

Chrome 视口决定页面布局。屏幕上的物理选区决定录制范围，终端会同时显示两组尺寸。如果系统无法确认选区，命令会报错。需要固定 MP4 宽高时，使用以下 OBS 流程。

## 备选流程 · OBS Studio

### 环境准备

使用 Windows、Node.js 22 或更高版本，以及 OBS Studio 32 的 64 位标准安装。标准安装包含 OBS 浏览器源和 WebSocket。OBS 装在自定义位置时，把 `DEMO_OBS_ROOT` 设为 OBS 安装目录。

### 提示词模板

```text
请用 D:\Projects\demo-recording\record.cjs 准备 OBS 录屏。
页面是 <网页链接或 HTML 文件路径>。
MP4 输出尺寸是 1920×1080。
请打开页面交互窗口并配置好 OBS，等我手动点「开始录制」。
```

### 录制

1. 在 OBS 打开的「交互」窗口里点击、滚动和输入。工具会把页面视口、OBS 画布和输出设为同一宽高。
2. 点 OBS 的 **开始录制**，或在交互窗口按 **Ctrl+Shift+F9**。结束时点 **停止录制**，或按 **Ctrl+Shift+F10**。
3. 停止后，资源管理器会自动打开「视频 → Demo Recordings」。格式为 H.264、30 fps、混合 MP4。Intel 显卡默认使用 Quick Sync ICQ 16，其他机器使用 x264 CRF 16。

OBS 浏览器源录制网页渲染画面和页面音频。页面自行绘制的指针、点击反馈和弹层会进入视频。
