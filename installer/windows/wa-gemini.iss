#ifndef MyAppVersion
  #define MyAppVersion "1.0.0"
#endif

#define MyAppName "WA-Gemini"
#define MyAppPublisher "WA-Gemini Team"
#define MyAppURL "https://github.com/ark7/wa-gemini"
#define MyAppLauncher "Launch-WA-Gemini.vbs"

[Setup]
AppId={{8D6E4A2F-59F2-4B83-A66B-74351D9021C9}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppUpdatesURL={#MyAppURL}/releases
DefaultDirName={localappdata}\Programs\WA-Gemini
DefaultGroupName=WA-Gemini
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DisableProgramGroupPage=yes
SetupIconFile=wa-gemini.ico
UninstallDisplayIcon={app}\wa-gemini.ico
OutputDir=..\..\dist-installer
OutputBaseFilename=WA-Gemini-Setup-{#MyAppVersion}-x64
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Buat ikon WA-Gemini di Desktop"; GroupDescription: "Shortcut:"
Name: "autostart"; Description: "Jalankan WA-Gemini otomatis saat login Windows"; GroupDescription: "Opsi Startup:"; Flags: unchecked

[Files]
Source: "..\..\dist-installer\staging\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\WA-Gemini"; Filename: "wscript.exe"; Parameters: """{app}\{#MyAppLauncher}"""; WorkingDir: "{app}"; IconFilename: "{app}\wa-gemini.ico"
Name: "{group}\Stop WA-Gemini"; Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""{app}\Stop-WA-Gemini.ps1"""; WorkingDir: "{app}"; IconFilename: "{app}\wa-gemini.ico"
Name: "{group}\Buka Folder Data & Backup"; Filename: "{localappdata}\WA-Gemini\data"
Name: "{group}\Panduan Penggunaan Windows"; Filename: "{app}\PANDUAN_WINDOWS.md"
Name: "{group}\Uninstall WA-Gemini"; Filename: "{uninstallexe}"
Name: "{autodesktop}\WA-Gemini"; Filename: "wscript.exe"; Parameters: """{app}\{#MyAppLauncher}"""; WorkingDir: "{app}"; IconFilename: "{app}\wa-gemini.ico"; Tasks: desktopicon
Name: "{userstartup}\WA-Gemini"; Filename: "wscript.exe"; Parameters: """{app}\{#MyAppLauncher}"""; WorkingDir: "{app}"; IconFilename: "{app}\wa-gemini.ico"; Tasks: autostart

[Run]
Filename: "wscript.exe"; Parameters: """{app}\{#MyAppLauncher}"""; Description: "Jalankan WA-Gemini sekarang (buka di browser)"; Flags: postinstall nowait skipifsilent

[Code]
procedure StopRunningWaGemini();
var
  ResultCode: Integer;
begin
  if FileExists(ExpandConstant('{app}\Stop-WA-Gemini.ps1')) then
  begin
    Exec(
      'powershell.exe',
      '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + ExpandConstant('{app}\Stop-WA-Gemini.ps1') + '"',
      '',
      SW_HIDE,
      ewWaitUntilTerminated,
      ResultCode
    );
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopRunningWaGemini();
  Result := '';
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  DataFolder: String;
begin
  if CurUninstallStep = usUninstall then
  begin
    StopRunningWaGemini();
  end
  else if CurUninstallStep = usPostUninstall then
  begin
    DataFolder := ExpandConstant('{localappdata}\WA-Gemini');
    if DirExists(DataFolder) then
    begin
      if MsgBox(
        'Apakah Anda ingin menghapus juga folder data lokal (riwayat chat SQLite & sesi login WhatsApp) di:' + #13#10 + DataFolder + #13#10#13#10 + 'Pilih NO (Direkomendasikan) jika hanya ingin upgrade versi atau mempertahankan riwayat chat.',
        mbConfirmation,
        MB_YESNO or MB_DEFBUTTON2
      ) = IDYES then
      begin
        DelTree(DataFolder, True, True, True);
      end;
    end;
  end;
end;
