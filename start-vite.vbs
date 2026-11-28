Set WshShell = CreateObject("WScript.Shell")
WshShell.Run "cmd.exe /c cd /d C:\Users\HP\Desktop\printQ\frontend && npm run dev > C:\Users\HP\Desktop\printQ\frontend\vite.log 2>&1", 0, False
