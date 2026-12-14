Unicode true
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"
!include "nsDialogs.nsh"
!ifdef NATIVE_WINDOWS
  !define INPUT_SEP "\"
!else
  !define INPUT_SEP "/"
!endif

Name "SNC Workspace Client"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\SNC Workspace Client"
RequestExecutionLevel user
SetCompressor lzma
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "SNC Workspace Client"
VIAddVersionKey "FileDescription" "SNC Workspace Client Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "SNC"

Var RuntimeMode
Var RunChoice

!define MUI_FINISHPAGE_RUN "$INSTDIR\SNC Workspace Client.exe"
!insertmacro MUI_PAGE_WELCOME
Page custom SelectMode ApplyMode
!insertmacro MUI_PAGE_INSTFILES
!define MUI_PAGE_CUSTOMFUNCTION_PRE BeforeFinish
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Korean"
!insertmacro MUI_LANGUAGE "English"

Function .onInit
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\SNC Workspace Client"
  StrCpy $RuntimeMode "install"
  ${GetParameters} $0
  ${GetOptions} $0 "/RUN" $1
  ${IfNot} ${Errors}
    Call SetPortablePath
    SetSilent silent
  ${EndIf}
FunctionEnd

Function SetPortablePath
  StrCpy $RuntimeMode "run"
  StrCpy $INSTDIR "$LOCALAPPDATA\SNC-Workspace-Client\portable\${VERSION}"
FunctionEnd

Function SelectMode
  !insertmacro MUI_HEADER_TEXT "실행 방법 선택" "SNC Workspace Client"
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${NSD_CreateRadioButton} 0 12u 100% 13u "바로 실행 (시작 메뉴 등록 없이 열기)"
  Pop $RunChoice
  ${NSD_Check} $RunChoice
  ${NSD_CreateRadioButton} 0 38u 100% 13u "설치 (시작 메뉴에 추가)"
  Pop $0
  nsDialogs::Show
FunctionEnd

Function ApplyMode
  ${NSD_GetState} $RunChoice $0
  ${If} $0 == ${BST_CHECKED}
    Call SetPortablePath
  ${Else}
    StrCpy $RuntimeMode "install"
    StrCpy $INSTDIR "$LOCALAPPDATA\Programs\SNC Workspace Client"
  ${EndIf}
FunctionEnd

Function BeforeFinish
  ${If} $RuntimeMode == "run"
    Abort
  ${EndIf}
FunctionEnd

Function .onInstSuccess
  ${If} $RuntimeMode == "run"
    ExecShell "open" "$INSTDIR\SNC Workspace Client.exe"
  ${EndIf}
FunctionEnd

Section
  ${If} $RuntimeMode == "run"
    ${If} ${FileExists} "$INSTDIR\.complete"
    ${AndIf} ${FileExists} "$INSTDIR\SNC Workspace Client.exe"
      Goto ready
    ${EndIf}
  ${EndIf}
  SetOutPath "$INSTDIR"
!ifdef DOWNLOAD_RUNTIME
  File "${PACKAGING}${INPUT_SEP}prepare-electron.ps1"
  DetailPrint "Electron 45.5.0 준비 중..."
  ExecWait '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\prepare-electron.ps1" -Destination "$INSTDIR"' $0
  ${If} $0 != 0
    MessageBox MB_ICONSTOP|MB_OK "Electron 설치에 실패했습니다. 인터넷 연결과 디스크 여유 공간을 확인해 주세요." /SD IDOK
    Abort
  ${EndIf}
!else
  File "/oname=SNC Workspace Client.exe" "${ELECTRON}${INPUT_SEP}electron.exe"
  File /r /x electron.exe "${ELECTRON}${INPUT_SEP}*"
!endif
  SetOutPath "$INSTDIR\resources\app"
  File /r "${APP}${INPUT_SEP}*"
  SetOutPath "$INSTDIR"
  ${If} $RuntimeMode == "run"
    FileOpen $0 "$INSTDIR\.complete" w
    FileClose $0
    Goto ready
  ${EndIf}
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateDirectory "$SMPROGRAMS\SNC Workspace Client"
  CreateShortCut "$SMPROGRAMS\SNC Workspace Client\SNC Workspace Client.lnk" "$INSTDIR\SNC Workspace Client.exe"
  ; Earlier versions installed a local OpenViking; the app now searches with built-in SQLite.
  Delete "$SMPROGRAMS\SNC Workspace Client\Install OpenViking.lnk"
  Delete "$INSTDIR\install-openviking.cmd"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SNCWorkspaceClient" "DisplayName" "SNC Workspace Client"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SNCWorkspaceClient" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SNCWorkspaceClient" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  ready:
SectionEnd

Function un.onInit
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\SNC Workspace Client"
FunctionEnd

Section "Uninstall"
  Delete "$SMPROGRAMS\SNC Workspace Client\SNC Workspace Client.lnk"
  Delete "$SMPROGRAMS\SNC Workspace Client\Install OpenViking.lnk"
  RMDir "$SMPROGRAMS\SNC Workspace Client"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SNCWorkspaceClient"
  RMDir /r "$INSTDIR"
SectionEnd
