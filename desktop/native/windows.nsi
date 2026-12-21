Target amd64-unicode
RequestExecutionLevel user
Name "Sepia"
OutFile "Sepia-Windows-x64.exe"
InstallDir "$LOCALAPPDATA\Programs\Sepia"
SetCompressor /FINAL zlib
SetDatablockOptimize on
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles

!define uninstallKey "Software\Microsoft\Windows\CurrentVersion\Uninstall\Sepia"
Section "Sepia"
    SetShellVarContext current
    ; A fresh directory avoids stale scripts, runtime DLLs and accidental overwrites.
    IfFileExists "$INSTDIR\*.*" 0 fresh
    MessageBox MB_OK|MB_ICONSTOP "Uninstall the previous Sepia application first. Projects and sessions are kept." /SD IDOK
    SetErrorLevel 1
    Abort
fresh:
    SetOutPath "$INSTDIR"
    File /r "Sepia\*"
    WriteUninstaller "$INSTDIR\Uninstall.exe"
    CreateShortcut "$SMPROGRAMS\Sepia.lnk" "$INSTDIR\Sepia.exe"
    WriteRegStr HKCU "${uninstallKey}" "DisplayName" "Sepia"
    WriteRegStr HKCU "${uninstallKey}" "DisplayIcon" "$INSTDIR\Sepia.exe"
    WriteRegStr HKCU "${uninstallKey}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd

Section "Uninstall"
    SetShellVarContext current
    Delete "$SMPROGRAMS\Sepia.lnk"
    !include "uninstall.nsh"
    Delete "$INSTDIR\Uninstall.exe"
    RMDir "$INSTDIR"
    DeleteRegKey HKCU "${uninstallKey}"
SectionEnd
