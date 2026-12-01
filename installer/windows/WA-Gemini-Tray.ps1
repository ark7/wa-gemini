$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$AppRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$DataDir = Join-Path $env:LOCALAPPDATA 'WA-Gemini\data'
$LogDir = Join-Path $DataDir 'logs'
$LogFile = Join-Path $LogDir 'server.log'
$AppUrl = 'http://localhost:3001'
$HealthUrl = 'http://127.0.0.1:3001/api/health'

New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

function Test-ServerAlive {
    try {
        $resp = Invoke-WebRequest -Uri $HealthUrl -UseBasicParsing -TimeoutSec 2
        return ($resp.StatusCode -eq 200)
    } catch {
        return $false
    }
}

function Test-TcpPort {
    param([int]$Port)
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
        if ($iar.AsyncWaitHandle.WaitOne(400, $false)) {
            $client.EndConnect($iar)
            return $true
        }
        return $false
    } catch {
        return $false
    } finally {
        $client.Close()
    }
}

# Single-instance check: if WA-Gemini server is already running, just open browser and exit
if (Test-ServerAlive) {
    Start-Process $AppUrl | Out-Null
    exit 0
}

$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\WA-Gemini-Tray-Instance', [ref]$createdNew)
if (-not $createdNew) {
    Start-Sleep -Milliseconds 700
    Start-Process $AppUrl | Out-Null
    exit 0
}

# Locate bundled portable Node.js first, fallback to system PATH
$BundledNode = Join-Path $AppRoot 'runtime\node.exe'
$NodeExe = if (Test-Path $BundledNode) { $BundledNode } else { 'node.exe' }
$ServerEntry = Join-Path $AppRoot 'server\dist\index.js'

if (-not (Test-Path $ServerEntry)) {
    [System.Windows.Forms.MessageBox]::Show(
        "File server WA-Gemini tidak ditemukan di:`n$ServerEntry",
        'WA-Gemini Error',
        [System.Windows.Forms.MessageBoxButtons]::OK,
        [System.Windows.Forms.MessageBoxIcon]::Error
    ) | Out-Null
    $mutex.ReleaseMutex()
    exit 1
}

$script:ServerProc = $null

function Start-WaGeminiServer {
    if ($script:ServerProc -and -not $script:ServerProc.HasExited) {
        return
    }

    if (Test-Path $LogFile) {
        $info = Get-Item $LogFile
        if ($info.Length -gt 2MB) {
            Move-Item -Force $LogFile "$LogFile.old"
        }
    }

    $env:WA_GEMINI_DATA_DIR = $DataDir
    $env:WA_GEMINI_STATIC_DIR = (Join-Path $AppRoot 'client\dist')
    $env:HOST = '127.0.0.1'
    $env:PORT = '3001'
    $runtimeDir = Join-Path $AppRoot 'runtime'
    if (Test-Path $runtimeDir) {
        $env:PATH = "$runtimeDir;$env:PATH"
    }

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $NodeExe
    $psi.Arguments = "`"$ServerEntry`""
    $psi.WorkingDirectory = (Join-Path $AppRoot 'server')
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true

    $proc = New-Object System.Diagnostics.Process
    $proc.StartInfo = $psi
    $proc.EnableRaisingEvents = $true

    Register-ObjectEvent -InputObject $proc -EventName OutputDataReceived -Action {
        if ($EventArgs.Data) {
            try {
                Add-Content -Path (Join-Path $env:LOCALAPPDATA 'WA-Gemini\data\logs\server.log') -Value $EventArgs.Data
            } catch {}
        }
    } | Out-Null

    Register-ObjectEvent -InputObject $proc -EventName ErrorDataReceived -Action {
        if ($EventArgs.Data) {
            try {
                Add-Content -Path (Join-Path $env:LOCALAPPDATA 'WA-Gemini\data\logs\server.log') -Value "[ERR] $($EventArgs.Data)"
            } catch {}
        }
    } | Out-Null

    $proc.Start() | Out-Null
    $proc.BeginOutputReadLine()
    $proc.BeginErrorReadLine()
    $script:ServerProc = $proc
}

function Stop-WaGeminiServer {
    if ($script:ServerProc -and -not $script:ServerProc.HasExited) {
        try {
            $script:ServerProc.Kill()
            $script:ServerProc.WaitForExit(3000) | Out-Null
        } catch {}
    }
    $script:ServerProc = $null
}

Start-WaGeminiServer

# Wait up to 15s for server readiness, then open browser
$ready = $false
for ($i = 0; $i -lt 30; $i++) {
    if (Test-ServerAlive) {
        $ready = $true
        break
    }
    Start-Sleep -Milliseconds 500
}
if ($ready) {
    Start-Process $AppUrl | Out-Null
}

# Build System Tray Icon & Context Menu
$NotifyIcon = New-Object System.Windows.Forms.NotifyIcon
$IconPath = Join-Path $AppRoot 'wa-gemini.ico'
if (Test-Path $IconPath) {
    $NotifyIcon.Icon = New-Object System.Drawing.Icon($IconPath)
} else {
    $NotifyIcon.Icon = [System.Drawing.SystemIcons]::Application
}
$NotifyIcon.Text = 'WA-Gemini (Aktif di http://localhost:3001)'
$NotifyIcon.Visible = $true

$Menu = New-Object System.Windows.Forms.ContextMenuStrip

$ItemOpen = $Menu.Items.Add('Buka WA-Gemini (Browser)')
$ItemOpen.Font = New-Object System.Drawing.Font($ItemOpen.Font, [System.Drawing.FontStyle]::Bold)
$ItemOpen.Add_Click({ Start-Process $AppUrl | Out-Null })

$ItemNineRouter = $Menu.Items.Add('Cek / Jalankan 9Router (AI Gateway)')
$ItemNineRouter.Add_Click({
    if (Test-TcpPort -Port 20128) {
        Start-Process 'http://localhost:20128' | Out-Null
        return
    }
    $routerDir = Join-Path $env:LOCALAPPDATA 'WA-Gemini\9router'
    $routerBin = Join-Path $routerDir 'node_modules\.bin\9router.cmd'
    $npmCmd = Join-Path $AppRoot 'runtime\npm.cmd'
    if (-not (Test-Path $npmCmd)) { $npmCmd = 'npm.cmd' }

    if (Test-Path $routerBin) {
        Start-Process 'cmd.exe' -ArgumentList "/k title 9Router Gateway && `"$routerBin`"" | Out-Null
    } else {
        $answer = [System.Windows.Forms.MessageBox]::Show(
            "9Router belum terpasang di komputer ini.`nInstall dan jalankan 9Router otomatis sekarang? (Membutuhkan internet)",
            '9Router AI Gateway',
            [System.Windows.Forms.MessageBoxButtons]::YesNo,
            [System.Windows.Forms.MessageBoxIcon]::Question
        )
        if ($answer -eq [System.Windows.Forms.DialogResult]::Yes) {
            New-Item -ItemType Directory -Force -Path $routerDir | Out-Null
            Start-Process 'cmd.exe' -ArgumentList "/k title Install & Jalankan 9Router && `"$npmCmd`" --prefix `"$routerDir`" install 9router && `"$routerBin`"" | Out-Null
        }
    }
})

$Menu.Items.Add('-') | Out-Null

$ItemRestart = $Menu.Items.Add('Restart Server WA-Gemini')
$ItemRestart.Add_Click({
    Stop-WaGeminiServer
    Start-Sleep -Milliseconds 400
    Start-WaGeminiServer
    $NotifyIcon.ShowBalloonTip(2500, 'WA-Gemini', 'Server berhasil direstart.', [System.Windows.Forms.ToolTipIcon]::Info)
})

$ItemDataFolder = $Menu.Items.Add('Buka Folder Data & Log')
$ItemDataFolder.Add_Click({ Start-Process 'explorer.exe' $DataDir | Out-Null })

$Menu.Items.Add('-') | Out-Null

$ItemExit = $Menu.Items.Add('Keluar (Matikan WA-Gemini)')
$ItemExit.Add_Click({
    Stop-WaGeminiServer
    $NotifyIcon.Visible = $false
    $NotifyIcon.Dispose()
    [System.Windows.Forms.Application]::Exit()
})

$NotifyIcon.ContextMenuStrip = $Menu
$NotifyIcon.Add_DoubleClick({ Start-Process $AppUrl | Out-Null })

if ($ready) {
    $NotifyIcon.ShowBalloonTip(3000, 'WA-Gemini Aktif', 'Aplikasi siap dipakai di browser (http://localhost:3001).', [System.Windows.Forms.ToolTipIcon]::Info)
} else {
    $NotifyIcon.ShowBalloonTip(4000, 'WA-Gemini Warning', 'Server membutuhkan waktu lebih lama untuk start. Cek Folder Data & Log.', [System.Windows.Forms.ToolTipIcon]::Warning)
}

try {
    [System.Windows.Forms.Application]::Run()
} finally {
    Stop-WaGeminiServer
    $NotifyIcon.Visible = $false
    $NotifyIcon.Dispose()
    try { $mutex.ReleaseMutex() } catch {}
}
