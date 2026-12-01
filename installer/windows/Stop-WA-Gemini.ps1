$ErrorActionPreference = 'SilentlyContinue'

# Terminate WA-Gemini server Node processes (matching server\dist\index.js)
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object {
    $_.CommandLine -and $_.CommandLine -like '*server*dist*index.js*'
} | ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force
}

# Terminate WA-Gemini Tray PowerShell hosts
Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" | Where-Object {
    $_.CommandLine -and $_.CommandLine -like '*WA-Gemini-Tray.ps1*'
} | ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force
}

exit 0
