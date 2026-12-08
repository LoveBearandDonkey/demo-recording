# Demo Recording

提供网页链接或 HTML 文件，工具会准备好录制画面。Chrome 默认复用你已打开的标签页，也可以在独立窗口中新开页面。需要固定 MP4 输出尺寸时，可使用 OBS。所有路线都由你手动开始和停止录制。

## 首选流程： 路线2.1 -> 路线2.2

### 环境准备

1. 使用 Windows 11，安装或更新 Windows 截图工具（Snipping Tool）。按 **Win+Shift+R** 可以检查当前版本是否提供区域录制。
2. 在截图工具的设置里开启录屏自动保存，使用默认位置「视频 → Screen Recordings」。
3. 安装 Google Chrome 和 Node.js 22 或更高版本。

使用 Codex 时，在当前项目或工作区发送对应的提示词，将其中的工具路径换成解压后的文件夹路径。录制本地 HTML 时，提供文件的完整路径。

### 路线 1 · 复用已打开的标签页（要求可控chrome，基本行不通，无需尝试）

先在 Chrome 打开页面，走一遍需要预热的交互，然后把页面留在录制起点。提供地址栏里的完整地址，包含查询参数和路由片段。若同一个地址开了多个标签页，只保留准备录制的那个匹配项。

Codex 会通过已有的 Chrome 调试连接或 Computer Use 设置原标签页的网页尺寸，并框选录制区域。如果 Chrome 弹出连接提示，点击「允许」。连接失败时，Codex 会说明具体原因。

```text
请用 Demo Recording 按路线 1（Chrome + Windows 截图工具）准备录屏。
工具在 <Demo Recording 文件夹的完整路径，如：D:\Projects\demo-recording>，请先读取里面的 AGENTS.md。
复用 Chrome 里已打开的页面，保留当前状态。
页面地址是 <从 Chrome 地址栏复制的完整地址>，网页尺寸用 1920×1080。
请自动设置网页尺寸、框选并校验。我来开始和停止录制。
本次只准备路线 1 所需的工具和环境。遇到阻碍请说明原因，由我决定是否切换路线。
```

### 路线 2 · 在独立窗口中新开页面

#### 路线 2.1 · 桌面快捷方式

1. 在 GitHub 仓库页点 **Code → Download ZIP**，将整个 ZIP 解压到你打算存放工具的文件夹。
2. 打开解压后的仓库文件夹，双击 [create-desktop-shortcut.cmd](create-desktop-shortcut.cmd)。它会在桌面创建「Demo Recording - 路线 2」。换电脑或移动工具文件夹后，在新位置重复这一步。
3. 双击桌面快捷方式，粘贴已可访问的网页链接，按 **Enter** 或点击「准备录屏」。工具会设置 `1920×1080` 网页视口，并自动框选和校验。准备好后，在截图工具中点 **开始**。录完点 **停止**，视频保存后，资源管理器会打开保存目录。

从 ZIP 解压后，如果 PowerShell 提示脚本未签名，确认 ZIP 来自此仓库，再右键单击 `launch-route2.ps1` 和 `screen-windows.ps1`，在各自的「属性」中勾选「解除锁定」。[Microsoft 说明](https://learn.microsoft.com/powershell/module/microsoft.powershell.core/about/about_signing)

#### 路线 2.2 · 通过 Codex 准备



##### 提示词模板

```text
请用 Demo Recording 按路线 2.2（Chrome + Windows 截图工具）准备录屏。
工具在 <Demo Recording 文件夹的完整路径，如：D:\Projects\demo-recording>，请先读取里面的 AGENTS.md。
在新的 Chrome 窗口里打开 <网页链接或 HTML 文件路径>。
网页尺寸用 1920×1080。请自动适配窗口、框选并校验录制区域，我来开始和停止录制。
本次只准备路线 2.2 所需的工具和环境。遇到阻碍请说明原因，由我决定是否切换路线。
```

### 开始和停止录制

1. 工具会框选网页并打开保存目录。实际录制尺寸受屏幕可用空间和显示缩放影响。通过 Codex 准备时，Codex 会报告网页尺寸和实际选区尺寸。
2. 等选区准备好后，在截图工具中点 **开始**。录制期间保持 Chrome 的位置和缩放。需要录页面声音时，检查截图工具工具栏的系统音频开关。
3. 点 **停止**。截图工具完成自动保存后，资源管理器会打开保存目录。若关闭了自动保存，在录制预览中点 **另存为**。下次走路线 2 前，先关闭上次的专用 Chrome 窗口。

## 路线 3 · OBS Studio （不推荐尝试）

### 环境准备

在 Windows 上安装 Node.js 22 或更高版本和 OBS Studio 32（64 位标准版）。OBS 装在自定义位置时，把安装位置告诉 Codex。

### 提示词模板

```text
请用 Demo Recording 按路线 3（OBS Studio）准备录屏。
工具在 <Demo Recording 文件夹的完整路径，如：D:\Projects\demo-recording>，请先读取里面的 AGENTS.md。
页面是 <网页链接或 HTML 文件路径>，MP4 尺寸要正好是 1920×1080。
本次只准备路线 3 所需的工具和环境。遇到阻碍请说明原因，由我决定是否切换路线。
准备好后我来点「开始录制」。
```

### 录制

1. 在 OBS 打开的「交互」窗口里点击、滚动和输入。工具会把页面视口、OBS 画布和输出设为同一宽高。
2. 点 OBS 的 **开始录制**，或在交互窗口按 **Ctrl+Shift+F9**。结束时点 **停止录制**，或按 **Ctrl+Shift+F10**。
3. 停止后，资源管理器会自动打开「视频 → Demo Recordings」，里面可以找到录好的 MP4。

OBS 浏览器源录制网页渲染画面和页面音频。页面自行绘制的指针、点击反馈和弹层会进入视频。
