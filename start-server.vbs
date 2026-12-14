Option Explicit
Dim shell, files, folder, command
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
folder = files.GetParentFolderName(WScript.ScriptFullName)
command = Chr(34) & WScript.Arguments(0) & Chr(34) & " --preserve-symlinks --preserve-symlinks-main " & Chr(34) & folder & "\serve.mjs" & Chr(34) & " --standalone --no-open"
shell.CurrentDirectory = folder
shell.Run command, 0, False
