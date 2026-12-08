$ErrorActionPreference = 'Stop'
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
$request = ConvertFrom-Json $env:DEMO_SCREEN_REQUEST
[DemoRecording.ScreenCapture]::UsePhysicalPixels()
switch ($request.action) {
    'maximize' { [DemoRecording.ScreenCapture]::Maximize($request.marker) }
    'measure' { [DemoRecording.ScreenCapture]::Measure($request.marker) }
    'select' {
        [DemoRecording.ScreenCapture]::Select(
            $request.handle, $request.x, $request.y, $request.width, $request.height)
    }
    default { throw 'Unknown screen recording operation.' }
}
