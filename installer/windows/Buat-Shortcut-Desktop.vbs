Set objShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
strDir = fso.GetParentFolderName(WScript.ScriptFullName)
strDesktop = objShell.SpecialFolders("Desktop")
Set shortcut = objShell.CreateShortcut(fso.BuildPath(strDesktop, "WA-Gemini.lnk"))
shortcut.TargetPath = "wscript.exe"
shortcut.Arguments = """" & fso.BuildPath(strDir, "Launch-WA-Gemini.vbs") & """"
shortcut.WorkingDirectory = strDir
shortcut.IconLocation = fso.BuildPath(strDir, "wa-gemini.ico") & ",0"
shortcut.Description = "WA-Gemini - AI Sales & Supervisor WhatsApp"
shortcut.Save
MsgBox "Shortcut Desktop 'WA-Gemini' berhasil dibuat!", vbInformation, "WA-Gemini"
