param([switch]$Batch)

$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Drawing,System.Windows.Forms,UIAutomationClient,UIAutomationTypes,WindowsBase
$source = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'ScreenCapture.cs')
Add-Type -TypeDefinition $source -ReferencedAssemblies @(
    [Drawing.Bitmap].Assembly.Location,
    [Windows.Forms.Screen].Assembly.Location,
    [Windows.Automation.AutomationElement].Assembly.Location,
    [Windows.Automation.ControlType].Assembly.Location,
    [Windows.Rect].Assembly.Location
)
[DemoRecording.ScreenCapture]::UsePhysicalPixels()

function Invoke-ScreenOperation($request) {
    switch ($request.action) {
        'maximize' { [DemoRecording.ScreenCapture]::Maximize($request.marker) }
        'measure' { [DemoRecording.ScreenCapture]::Measure($request.marker) }
        'prepared-viewport' { [DemoRecording.ScreenCapture]::PreparedViewport($request.title, $request.width, $request.height) }
        'viewport' {
            [DemoRecording.ScreenCapture]::Viewport($request.handle, $request.width, $request.height, [bool]$request.settle)
        }
        'select' {
            [DemoRecording.ScreenCapture]::Select(
                $request.handle, $request.x, $request.y, $request.width, $request.height, [bool]$request.live, $request.title)
        }
        default { throw 'Unknown screen recording operation.' }
    }
}

if ($Batch) {
    while ($null -ne ($line = [Console]::ReadLine())) {
        try {
            $request = ConvertFrom-Json -InputObject $line
            $response = @{ result = [string](Invoke-ScreenOperation $request) }
        } catch {
            $response = @{ error = $_.Exception.Message }
        }
        [Console]::WriteLine((ConvertTo-Json -InputObject $response -Compress))
    }
    return
}

$request = ConvertFrom-Json $env:DEMO_SCREEN_REQUEST
if ($request.action -eq 'open-after-save') {
    $since = [DateTimeOffset]::FromUnixTimeMilliseconds($request.since).UtcDateTime
    $recentSnippingTool = [DateTime]::UtcNow
    $watcher = [IO.FileSystemWatcher]::new($request.folder, '*.mp4')
    try {
        while ([IO.File]::Exists($request.lease) -and [IO.File]::ReadAllText($request.lease) -eq $request.token) {
            $now = [DateTime]::UtcNow
            $videos = Get-ChildItem -LiteralPath $request.folder -Filter '*.mp4' -File | Where-Object {
                $_.CreationTimeUtc -ge $since -and $_.Length -gt 0 -and ($now - $_.LastWriteTimeUtc).TotalMilliseconds -ge 500
            }
            foreach ($video in $videos) {
                if ([DemoRecording.ScreenCapture]::IsSnippingCaptureActive()) { break }
                try {
                    # Denying write sharing ensures the recorder has released the file.
                    $read = $video.Open([IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]'Read, Delete')
                    $read.Dispose()
                } catch [IO.IOException] {
                    continue
                }
                if ([IO.File]::ReadAllText($request.lease) -eq $request.token) {
                    $shell = New-Object -ComObject Shell.Application
                    $shell.Explore($request.folder)
                }
                return
            }
            if (Get-Process -Name SnippingTool,ScreenClippingHost -ErrorAction SilentlyContinue) {
                $recentSnippingTool = $now
            } elseif (($now - $recentSnippingTool).TotalMinutes -ge 2) {
                # Give Windows time to finish saving after closing the capture window.
                return
            }
            $null = $watcher.WaitForChanged([IO.WatcherChangeTypes]::All, 1000)
        }
    } finally {
        $watcher.Dispose()
    }
    return
}

Invoke-ScreenOperation $request
