[CmdletBinding()]
param([switch]$CreateShortcut)

$ErrorActionPreference = 'Stop'

if ($CreateShortcut) {
    $desktop = [Environment]::GetFolderPath('DesktopDirectory')
    if (!$desktop -or !(Test-Path -LiteralPath $desktop -PathType Container)) {
        throw '找不到 Windows 桌面文件夹。'
    }

    $shell = New-Object -ComObject WScript.Shell
    $shortcutPath = Join-Path $desktop 'Demo Recording - 路线 2.lnk'
    $shortcutDescription = '打开 Demo Recording 路线 2'
    $shortcut = $shell.CreateShortcut($shortcutPath)
    if ((Test-Path -LiteralPath $shortcutPath) -and $shortcut.Description -ne $shortcutDescription) {
        throw "桌面已有同名快捷方式。请先重命名它。"
    }
    $shortcut.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $shortcut.Arguments = '-NoLogo -NoProfile -STA -WindowStyle Hidden -File "{0}"' -f $PSCommandPath
    $shortcut.WorkingDirectory = $PSScriptRoot
    $shortcut.Description = $shortcutDescription
    $shortcut.IconLocation = (Join-Path $env:SystemRoot 'System32\shell32.dll') + ',137'
    $shortcut.Save()
    return $shortcutPath
}

Add-Type -AssemblyName System.Windows.Forms,System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()

$form = New-Object Windows.Forms.Form -Property @{
    Text = 'Demo Recording'
    ClientSize = [Drawing.Size]::new(438, 123)
    AutoScaleMode = [Windows.Forms.AutoScaleMode]::Font
    FormBorderStyle = [Windows.Forms.FormBorderStyle]::FixedDialog
    StartPosition = [Windows.Forms.FormStartPosition]::CenterScreen
    MaximizeBox = $false
    MinimizeBox = $false
}

$label = New-Object Windows.Forms.Label -Property @{
    Text = '网页链接'
    AutoSize = $true
    Location = [Drawing.Point]::new(16, 15)
}
$link = New-Object Windows.Forms.TextBox -Property @{
    AccessibleName = '网页链接'
    Location = [Drawing.Point]::new(16, 37)
    Width = 406
    TabIndex = 0
}
$prepare = New-Object Windows.Forms.Button -Property @{
    Text = '准备录屏'
    Location = [Drawing.Point]::new(310, 76)
    Size = [Drawing.Size]::new(112, 31)
    TabIndex = 1
}
$form.Controls.AddRange(@($label, $link, $prepare))
$form.AcceptButton = $prepare
$form.ActiveControl = $link

$prepare.Add_Click({
    [Uri]$target = $null
    if (![Uri]::TryCreate($link.Text.Trim(), [UriKind]::Absolute, [ref]$target) -or $target.Scheme -notin 'http', 'https') {
        [void][Windows.Forms.MessageBox]::Show($form, '请粘贴以 http:// 或 https:// 开头的完整网页链接。', $form.Text)
        [void]$link.Focus()
        return
    }

    $form.Hide()
    try {
        $node = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if (!$node) { throw '找不到 Node.js。请安装 Node.js 22 或更高版本。' }

        $entryPoint = Join-Path $PSScriptRoot 'record.cjs'
        $processInfo = New-Object Diagnostics.ProcessStartInfo -Property @{
            FileName = $node.Source
            Arguments = '"{0}" --new -- "{1}"' -f $entryPoint, $target.AbsoluteUri
            WorkingDirectory = $PSScriptRoot
            UseShellExecute = $false
            CreateNoWindow = $true
            RedirectStandardOutput = $true
            RedirectStandardError = $true
            StandardOutputEncoding = [Text.Encoding]::UTF8
            StandardErrorEncoding = [Text.Encoding]::UTF8
        }

        $recording = [Diagnostics.Process]::Start($processInfo)
        try {
            $output = $recording.StandardOutput.ReadToEndAsync()
            $errors = $recording.StandardError.ReadToEndAsync()
            $recording.WaitForExit()
            if ($recording.ExitCode -ne 0) {
                $message = $errors.GetAwaiter().GetResult().Trim()
                if ($message -eq 'Close the previous Demo Recording Chrome window and its DevTools window first.') {
                    $message = '请先关闭上次录屏打开的 Chrome 窗口及其 DevTools 窗口，然后重试。'
                }
                if (!$message) { $message = $output.GetAwaiter().GetResult().Trim() }
                if (!$message) { $message = "录屏准备失败（退出码 $($recording.ExitCode)）。" }
                throw $message
            }
        } finally {
            $recording.Dispose()
        }
        $form.Close()
    } catch {
        $form.Visible = $true
        $form.Activate()
        [void][Windows.Forms.MessageBox]::Show($form, $_.Exception.Message, $form.Text, 'OK', 'Error')
        [void]$link.Focus()
    }
})

try {
    [void]$form.ShowDialog()
} finally {
    $form.Dispose()
}
