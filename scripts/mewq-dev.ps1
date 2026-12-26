[CmdletBinding()]
param([switch]$SetupOnly, [switch]$DesktopShortcut, [switch]$CheckMediaTools)

$ErrorActionPreference = 'Stop'
$systemModules = Join-Path $PSHOME 'Modules'
if ($env:PSModulePath) { $env:PSModulePath = "$systemModules;$env:PSModulePath" }
else { $env:PSModulePath = $systemModules }
$root = Split-Path -Parent $PSScriptRoot
$launchMutex = $null
$ownsLaunch = $false
$launchLog = $null

function Get-Sha256([string]$filePath) {
    $algorithm = [System.Security.Cryptography.SHA256]::Create()
    $file = [IO.File]::OpenRead($filePath)
    try {
        return [BitConverter]::ToString($algorithm.ComputeHash($file)).Replace('-', '')
    } finally {
        $file.Dispose()
        $algorithm.Dispose()
    }
}

function Show-MewqWindow([string]$appState) {
    $runtimeFile = Join-Path $appState 'userdata/server-runtime.json'
    try {
        if (-not (Test-Path -LiteralPath $runtimeFile)) { return $false }
        $runtime = Get-Content -Raw -LiteralPath $runtimeFile | ConvertFrom-Json
        $backendId = [int]$runtime.pid
        if ($backendId -le 0) { return $false }
        $backend = Get-CimInstance Win32_Process -Filter "ProcessId=$backendId"
        if (-not $backend -or -not $backend.CommandLine.Contains((Join-Path $root 'apps\server\.electron-runtime'))) {
            return $false
        }
        $app = Get-Process -Id $backend.ParentProcessId -ErrorAction SilentlyContinue
        if (-not $app -or $app.ProcessName -ne 'electron' -or -not $app.MainWindowHandle) {
            return $false
        }
        Add-Type -Namespace Mewq -Name DesktopWindow -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr window, int command);
'@
        if ([Mewq.DesktopWindow]::IsIconic($app.MainWindowHandle)) {
            [void][Mewq.DesktopWindow]::ShowWindowAsync($app.MainWindowHandle, 9)
        }
        [void](New-Object -ComObject WScript.Shell).AppActivate($app.Id)
        return $true
    } catch {
        return $false
    }
}

function Test-MewqMediaTools([string]$cli) {
    $ffmpeg = Get-Command ffmpeg.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    $ffprobe = Get-Command ffprobe.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $ffmpeg -or -not $ffprobe) { throw 'Install FFmpeg and FFprobe and add them to PATH.' }
    $videoFilters = & $ffmpeg.Source -hide_banner -filters
    if ($LASTEXITCODE -ne 0 -or -not ($videoFilters -match '\sdrawtext\s')) {
        throw 'MewQ cover generation requires FFmpeg with the drawtext filter.'
    }
    $encoders = & $ffmpeg.Source -hide_banner -encoders
    if ($LASTEXITCODE -ne 0 -or -not ($encoders -match '\slibx264\s')) {
        throw 'MewQ MP4 export requires FFmpeg with the libx264 encoder.'
    }
    $probeVersion = & $ffprobe.Source -version | Select-Object -First 1
    if ($LASTEXITCODE -ne 0 -or $probeVersion -notmatch '^ffprobe version ') { throw 'FFprobe could not run.' }
    $engineVersion = & node $cli --version
    if ($LASTEXITCODE -ne 0 -or $engineVersion -ne '0.9.97') { throw 'HyperFrames 0.9.97 could not run.' }
    $browserPaths = @($env:HYPERFRAMES_BROWSER_PATH)
    if (-not $env:HYPERFRAMES_BROWSER_PATH) {
        $browserPaths += & node -p "require('./apps/server/node_modules/playwright-core').chromium.executablePath()"
        foreach ($location in @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA)) {
            if ($location) {
                $browserPaths += Join-Path $location 'Google/Chrome/Application/chrome.exe'
                $browserPaths += Join-Path $location 'Microsoft/Edge/Application/msedge.exe'
            }
        }
    }
    $browser = $browserPaths | Where-Object { $_ -and [IO.Path]::IsPathRooted($_) -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
    if (-not $browser) { throw 'Install Chromium or set HYPERFRAMES_BROWSER_PATH to its executable.' }
    Write-Output "HyperFrames $engineVersion"
    Write-Output $probeVersion
    Write-Output "FFmpeg with libx264 and drawtext at $($ffmpeg.Source)"
    Write-Output "Chromium at $browser"
}

Push-Location -LiteralPath $root
try {
    if ([System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne 'X64') {
        throw 'This bootstrap is for Windows x64.'
    }

    $gitDir = git rev-parse --absolute-git-dir
    if ($LASTEXITCODE -ne 0) { throw 'Open the MewQ Motion Git checkout first.' }
    $defaultHome = Join-Path $gitDir 'mewq-dev-data'
    if (-not $env:MEWQ_MOTION_HOME) { $env:MEWQ_MOTION_HOME = $defaultHome }
    if ($DesktopShortcut) {
        if (Show-MewqWindow $env:MEWQ_MOTION_HOME) { return }
        $hash = [System.Security.Cryptography.SHA256]::Create()
        try {
            $instance = [BitConverter]::ToString($hash.ComputeHash(
                [Text.Encoding]::UTF8.GetBytes([IO.Path]::GetFullPath($env:MEWQ_MOTION_HOME).ToUpperInvariant())
            )).Replace('-', '')
        } finally { $hash.Dispose() }
        $launchMutex = [System.Threading.Mutex]::new($false, "Local\MewQMotion-$instance")
        try { $ownsLaunch = $launchMutex.WaitOne(0) }
        catch [System.Threading.AbandonedMutexException] { $ownsLaunch = $true }
        if (-not $ownsLaunch) { return }
        New-Item -ItemType Directory -Path $env:MEWQ_MOTION_HOME -Force | Out-Null
        $launchLog = Join-Path $env:MEWQ_MOTION_HOME 'desktop-launch.log'
    }
    $toolchain = Join-Path $gitDir 'mewq-toolchain'
    New-Item -ItemType Directory -Path $toolchain -Force | Out-Null

    $manifest = Get-Content -Raw -LiteralPath 'package.json' | ConvertFrom-Json
    $nodeVersion = $manifest.engines.node
    $nodeName = "node-v$nodeVersion-win-x64"
    $nodeDir = Join-Path $toolchain $nodeName
    if (-not (Test-Path -LiteralPath (Join-Path $nodeDir 'node.exe'))) {
        $nodeRelease = "https://nodejs.org/dist/v$nodeVersion"
        $archive = Join-Path $toolchain "$nodeName.zip"
        Invoke-WebRequest "$nodeRelease/$nodeName.zip" -OutFile $archive
        $checksums = (Invoke-RestMethod "$nodeRelease/SHASUMS256.txt") -split '\r?\n'
        $line = $checksums | Where-Object { $_ -match "\s+$([regex]::Escape($nodeName)).zip$" }
        if (-not $line -or (Get-Sha256 $archive) -ne ($line -split '\s+')[0]) {
            throw 'The pinned Node.js download failed checksum verification.'
        }
        Expand-Archive -LiteralPath $archive -DestinationPath $toolchain -Force
    }

    $toolsBin = Join-Path $toolchain 'node_modules/.bin'
    $env:PATH = "$nodeDir;$toolsBin;$env:PATH"
    $pnpm = Join-Path $toolsBin 'pnpm.cmd'
    $pnpmVersion = $manifest.packageManager -replace '^pnpm@', ''
    if (-not (Test-Path -LiteralPath $pnpm) -or (& $pnpm --version) -ne $pnpmVersion) {
        npm.cmd install --prefix $toolchain --no-package-lock --no-audit --no-fund "pnpm@$pnpmVersion"
        if ($LASTEXITCODE -ne 0) { throw 'Could not install the pinned pnpm version.' }
    }

    $renderTools = Join-Path $toolchain 'hyperframes'
    $cli = Join-Path $renderTools 'node_modules/hyperframes/bin/hyperframes.mjs'
    if (-not (Test-Path -LiteralPath $cli) -or (node $cli --version) -ne '0.9.97') {
        npm.cmd install --prefix $renderTools --no-package-lock --no-audit --no-fund hyperframes@0.9.97
        if ($LASTEXITCODE -ne 0) { throw 'Could not install HyperFrames.' }
    }
    $env:MEWQ_HYPERFRAMES_CLI = $cli

    $lockHash = Get-Sha256 (Join-Path $root 'pnpm-lock.yaml')
    $lockStamp = Join-Path $toolchain 'workspace-lock.sha256'
    if (-not (Test-Path -LiteralPath 'node_modules/.bin/vp.cmd') -or
        -not (Test-Path -LiteralPath $lockStamp) -or (Get-Content -LiteralPath $lockStamp) -ne $lockHash) {
        & $pnpm install --frozen-lockfile
        if ($LASTEXITCODE -ne 0) { throw 'Could not install the workspace dependencies.' }
        Set-Content -LiteralPath $lockStamp -Value $lockHash
    }

    if ($CheckMediaTools) {
        Test-MewqMediaTools $cli
        return
    }
    if ($SetupOnly) { return }

    $env:T3CODE_DEV_SEED = '0'
    $env:T3CODE_DISABLE_AUTO_UPDATE = '1'
    $env:T3CODE_TELEMETRY_ENABLED = 'false'
    if ($DesktopShortcut) {
        $pnpmEntry = Join-Path $toolchain 'node_modules/pnpm/bin/pnpm.mjs'
        $launcher = Start-Process -FilePath (Join-Path $nodeDir 'node.exe') `
            -ArgumentList @(('"{0}"' -f $pnpmEntry), 'run', 'dev:desktop', '--home-dir', ('"{0}"' -f $env:MEWQ_MOTION_HOME)) `
            -WorkingDirectory $root -WindowStyle Hidden -Wait -PassThru `
            -RedirectStandardOutput $launchLog -RedirectStandardError "$launchLog.stderr"
        if ($launcher.ExitCode -ne 0) { throw "Desktop launcher exited with code $($launcher.ExitCode)." }
    } else {
        & $pnpm run dev:desktop --home-dir $env:MEWQ_MOTION_HOME
        exit $LASTEXITCODE
    }
} catch {
    if (-not $DesktopShortcut) { throw }
    if ($launchLog) { Add-Content -LiteralPath "$launchLog.stderr" -Encoding UTF8 -Value $_.Exception.Message }
    $popup = New-Object -ComObject WScript.Shell
    [void]$popup.Popup("MewQ Motion 启动失败。`n$($_.Exception.Message)`n$launchLog.stderr", 0, 'MewQ Motion', 16)
    exit 1
} finally {
    if ($ownsLaunch) { $launchMutex.ReleaseMutex() }
    if ($launchMutex) { $launchMutex.Dispose() }
    Pop-Location
}
