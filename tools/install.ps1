# Builds Lumen.exe and installs it for the current user:
#   * copies the app to %LOCALAPPDATA%\Programs\Lumen
#   * Desktop + Start Menu shortcuts
#   * asks Windows to run it on the power-saving (integrated) GPU
#   * starts it and turns on "Start with Windows"
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

Write-Host 'Building Lumen.exe...'
npm run package | Out-Host
if ($LASTEXITCODE -ne 0) { throw 'Packaging failed' }
$build = Join-Path $root 'dist\Lumen-win32-x64'

# Stop a running copy (installed or dev) so files can be replaced.
Get-Process Lumen -ErrorAction SilentlyContinue | Stop-Process -Force
Get-CimInstance Win32_Process -Filter "Name='electron.exe'" |
  Where-Object { $_.CommandLine -like "*$root*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Sleep -Milliseconds 800

$dest = Join-Path $env:LOCALAPPDATA 'Programs\Lumen'
Write-Host "Installing to $dest"
New-Item -ItemType Directory -Force $dest | Out-Null
robocopy $build $dest /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Copy failed ($LASTEXITCODE)" }
$exe = Join-Path $dest 'Lumen.exe'

$shell = New-Object -ComObject WScript.Shell
foreach ($dir in @([Environment]::GetFolderPath('Desktop'), (Join-Path ([Environment]::GetFolderPath('Programs')) ''))) {
  $lnk = $shell.CreateShortcut((Join-Path $dir 'Lumen.lnk'))
  $lnk.TargetPath = $exe
  $lnk.WorkingDirectory = $dest
  $lnk.IconLocation = "$exe,0"
  $lnk.Description = 'Lumen live wallpapers'
  $lnk.Save()
}
Write-Host 'Shortcuts created (Desktop + Start Menu)'

# Battery: prefer the integrated GPU for Lumen (Settings > System > Display > Graphics).
$gpuKey = 'HKCU:\Software\Microsoft\DirectX\UserGpuPreferences'
if (-not (Test-Path $gpuKey)) { New-Item -Path $gpuKey | Out-Null }  # never -Force: it would wipe other apps' entries
Set-ItemProperty -Path $gpuKey -Name $exe -Value 'GpuPreference=1;'
Write-Host 'GPU preference: power saving'

Start-Process $exe -ArgumentList '--enable-startup'
Write-Host 'Lumen is running and will start with Windows.'
