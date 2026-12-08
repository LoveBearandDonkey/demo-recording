# Demo Recording

给 OBS 传入一个网页链接或 HTML 文件和指定尺寸。工具打开页面交互窗口，把页面视口、OBS 画布和输出设成相同的宽高。录制由你手动开始。

## 环境准备

1. **使用 Windows 电脑。** 工具使用 Windows 自带的 PowerShell。
2. **安装 OBS Studio 32。** 选择 64 位标准安装，内含录制网页所需的浏览器源和 OBS WebSocket。如果你自定义了安装位置，在提示词里一并告诉 Codex OBS 装在哪。
3. **安装 Node.js 22 或更高版本。**
4. **下载工具到本地。** 在仓库页面下载 ZIP 并解压，例如放到 `D:\Projects\demo-recording`。记下解压后 `record.cjs` 的完整路径，填入下面的提示词。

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

指定宽高时按提示词录制，省略尺寸时默认 1920×1080。选「主屏最大 16:9」时，2880×1800 的屏幕会得到 2880×1620。

如果 Demo 依赖本地预览服务，可以给出已打开的预览地址，也可以请 Codex 先启动项目的预览服务。

## 录制

1. 等 OBS 打开「交互」窗口。在交互窗口中点击、滚动和输入。
2. 点击 OBS 的「开始录制」，或在交互窗口按 **Ctrl+Shift+F9**。完成后点击「停止录制」，或按 **Ctrl+Shift+F10**。
3. 视频保存到 Windows「视频」下的 `Demo Recordings`。格式为 H.264、30 fps、混合 MP4。Intel 显卡使用 Quick Sync ICQ 22，其他机器使用 x264 CRF 22。文件大小随时长和画面变化量而变。

OBS 浏览器源录制页面画面及页面音频。交互窗口使用独立的浏览器会话。系统鼠标和浏览器原生弹窗不会进入视频，页面自行绘制的指针、点击反馈和弹层会被录入。
