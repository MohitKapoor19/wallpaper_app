; Lumen Setup: per-user installer (no admin needed). Built by `npm run setup`
; from dist\Lumen-win32-x64 (made by `npm run package`).
#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif

[Setup]
AppId={{7E3C2A51-4C1B-4D8E-9C55-1A6F0B9D2E73}
AppName=Lumen
AppVersion={#AppVersion}
AppPublisher=Lumen
AppComments=Live wallpapers for Windows
DefaultDirName={localappdata}\Programs\Lumen
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=..\dist
OutputBaseFilename=Lumen-Setup-{#AppVersion}
SetupIconFile=..\assets\lumen.ico
UninstallDisplayIcon={app}\Lumen.exe
UninstallDisplayName=Lumen
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=force
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

[Tasks]
Name: desktopicon; Description: "Create a &desktop shortcut"
Name: startup; Description: "Start Lumen with &Windows"

[Files]
Source: "..\dist\Lumen-win32-x64\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{userprograms}\Lumen"; Filename: "{app}\Lumen.exe"; Comment: "Lumen live wallpapers"
Name: "{userdesktop}\Lumen"; Filename: "{app}\Lumen.exe"; Comment: "Lumen live wallpapers"; Tasks: desktopicon

[Registry]
; Battery: ask Windows to run Lumen on the power-saving (integrated) GPU.
Root: HKCU; Subkey: "Software\Microsoft\DirectX\UserGpuPreferences"; ValueType: string; ValueName: "{app}\Lumen.exe"; ValueData: "GpuPreference=1;"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "com.lumen.wallpaper"; ValueData: """{app}\Lumen.exe"" --hidden"; Tasks: startup; Flags: uninsdeletevalue

[Run]
Filename: "{app}\Lumen.exe"; Description: "Launch Lumen"; Flags: nowait postinstall

[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/F /IM Lumen.exe"; Flags: runhidden; RunOnceId: "StopLumen"

[UninstallDelete]
Type: dirifempty; Name: "{app}"
