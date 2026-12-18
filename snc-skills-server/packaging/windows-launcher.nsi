; SNC Workspace all-in-one EXE. The same file installs and launches:
;  first run  - asks for a folder (default C:\SNC), unpacks snc-skills-server, snc-skills-client and
;               ai-data-bank that are embedded in this EXE (no Git needed), copies itself there and
;               adds Start menu and desktop shortcuts, then runs the bootstrap (Node.js via nvm,
;               Python via conda, Electron; blocked downloads ask for a mirror) and starts.
;  later runs - the shortcuts open the copied EXE, which only refreshes code from a newer EXE and starts.
; User data is never overwritten: ai-data-bank is unpacked only when it is missing, and Git checkouts are
; left to "git pull". No administrator rights are needed.
Unicode true
SetCompressor /SOLID lzma
!include LogicLib.nsh
!include FileFunc.nsh

Name "${PRODUCT_NAME}"
OutFile "${OUTPUT}"
RequestExecutionLevel user
SilentInstall silent
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${PRODUCT_NAME}"
VIAddVersionKey "FileDescription" "${PRODUCT_NAME}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "CompanyName" "SNC"
VIAddVersionKey "LegalCopyright" "SNC"

!define REG_KEY "Software\SNC\Workspace"
!define EXE_NAME "${PRODUCT_NAME}.exe"

Var Root
Var Installed
Var Params
Var PrepareOnly
!if "${LAUNCH_SCRIPT}" == "start-with-client.cmd"
Var LicenseFile
!endif

; $0 = candidate workspace folder (or its snc-skills-server folder). Sets $Root when it is a workspace.
Function UseCandidate
  ${If} $Root != ""
  ${OrIf} $0 == ""
    Return
  ${EndIf}
  GetFullPathName $0 "$0"
  ${If} ${FileExists} "$0\snc-skills-server\${LAUNCH_SCRIPT}"
    StrCpy $Root "$0"
  ${ElseIf} ${FileExists} "$0\${LAUNCH_SCRIPT}"
  ${AndIf} ${FileExists} "$0\setup-local.mjs"
    GetFullPathName $Root "$0\.."
  ${EndIf}
FunctionEnd

Function ChooseRoot
  MessageBox MB_YESNOCANCEL|MB_ICONQUESTION "${PRODUCT_NAME}을(를) C:\SNC에 설치하고 실행할까요?$\r$\n$\r$\n예: C:\SNC에 설치$\r$\n아니요: 다른 폴더 선택 (공백·한글이 없는 경로 권장)" IDYES default IDNO pick
  Quit
  default:
    StrCpy $Root "C:\SNC"
    Return
  pick:
    nsDialogs::SelectFolderDialog "SNC Workspace를 설치할 폴더를 선택하세요. 공백·한글이 없는 경로를 권장합니다." "C:\"
    Pop $0
    StrCmp $0 "error" 0 +2
    Quit
    ; An existing non-empty folder gets an SNC subfolder so nothing next to it is touched.
    ${If} ${FileExists} "$0\snc-skills-server\*.*"
      StrCpy $Root "$0"
    ${Else}
      ${GetFileName} "$0" $1
      ${If} $1 == "SNC"
        StrCpy $Root "$0"
      ${Else}
        StrCpy $Root "$0\SNC"
      ${EndIf}
    ${EndIf}
FunctionEnd

Section
  ; Command-line options go to the start script, e.g. --prepare-only installs without starting.
  ${GetParameters} $Params
  ClearErrors
  ${GetOptions} $Params "--prepare-only" $0
  ${IfNot} ${Errors}
    StrCpy $PrepareOnly "1"
  ${EndIf}
  ReadEnvStr $0 "SNC_WORKSPACE_ROOT"
  Call UseCandidate
  ; SNC_WORKSPACE_ROOT naming a new folder installs there without asking (unattended setup).
  ReadEnvStr $0 "SNC_WORKSPACE_ROOT"
  ${If} $Root == ""
  ${AndIf} $0 != ""
    GetFullPathName $Root "$0"
  ${EndIf}
  ReadRegStr $0 HKCU "${REG_KEY}" "Root"
  Call UseCandidate
  StrCpy $0 "$EXEDIR"
  Call UseCandidate
  StrCpy $0 "$EXEDIR\.."
  Call UseCandidate
  StrCpy $0 "C:\SNC"
  Call UseCandidate
  ${If} $Root == ""
    Call ChooseRoot
  ${EndIf}
  CreateDirectory "$Root"
  CreateDirectory "$Root\.snc-tools"
  ${IfNot} ${FileExists} "$Root\*.*"
    MessageBox MB_ICONSTOP|MB_OK "폴더를 만들 수 없습니다: $Root"
    SetErrorLevel 1
    Quit
  ${EndIf}

  ; Code from this EXE replaces older unpacked code (never Git checkouts) once per build.
  ReadRegStr $Installed HKCU "${REG_KEY}" "Build"
  ${If} ${FileExists} "$Root\snc-skills-server\.git\*.*"
    ${IfNot} ${FileExists} "$Root\snc-skills-server\bootstrap.ps1"
      MessageBox MB_ICONEXCLAMATION|MB_OK "$Root\snc-skills-server는 Git 저장소입니다. 'git pull'로 최신 버전을 받은 뒤 다시 실행하세요."
      SetErrorLevel 1
      Quit
    ${EndIf}
  ${ElseIf} $Installed != "${BUILD_ID}"
  ${OrIfNot} ${FileExists} "$Root\snc-skills-server\bootstrap.ps1"
    SetOutPath "$Root\snc-skills-server"
    File /r "${PAYLOAD}\snc-skills-server\*.*"
  ${EndIf}
  ${IfNot} ${FileExists} "$Root\snc-skills-client\.git\*.*"
    ${If} $Installed != "${BUILD_ID}"
    ${OrIfNot} ${FileExists} "$Root\snc-skills-client\package.json"
      SetOutPath "$Root\snc-skills-client"
      File /r "${PAYLOAD}\snc-skills-client\*.*"
    ${EndIf}
  ${EndIf}
  ; ai-data-bank holds the user's pipelines and records: unpack only into an empty place.
  ${IfNot} ${FileExists} "$Root\ai-data-bank\*.*"
    SetOutPath "$Root\ai-data-bank"
    File /r "${PAYLOAD}\ai-data-bank\*.*"
  ${EndIf}
  WriteRegStr HKCU "${REG_KEY}" "Root" "$Root"
  WriteRegStr HKCU "${REG_KEY}" "Build" "${BUILD_ID}"

  ; Keep a copy of this EXE in the workspace and point the shortcuts at it.
  ${If} "$EXEPATH" != "$Root\${EXE_NAME}"
    CopyFiles /SILENT "$EXEPATH" "$Root\${EXE_NAME}"
  ${EndIf}
  CreateShortCut "$SMPROGRAMS\${PRODUCT_NAME}.lnk" "$Root\${EXE_NAME}" "" "$Root\${EXE_NAME}" 0
  CreateShortCut "$DESKTOP\${PRODUCT_NAME}.lnk" "$Root\${EXE_NAME}" "" "$Root\${EXE_NAME}" 0
  SetOutPath "$Root\snc-skills-server"

!if "${LAUNCH_SCRIPT}" == "start-with-client.cmd"
  ; With a standard license the app opens straight on the dashboard. Without one it still opens,
  ; on the license screen with this server's address filled in, and continues to the dashboard.
  StrCpy $0 '"$SYSDIR\cmd.exe" /d /s /c ""$Root\snc-skills-server\${LAUNCH_SCRIPT}" $Params"'
  ${IfNot} ${FileExists} "$APPDATA\SNC Workspace Client Local\connection.json"
  ${AndIfNot} ${FileExists} "$Root\ai-data-bank\.local\licenses\standard.snc-license"
  ${AndIf} $PrepareOnly != "1"
    nsDialogs::SelectFileDialog open "$PROFILE\Downloads\standard.snc-license" "SNC 일반 라이선스 (취소하면 앱에서 키를 입력)|*.snc-license"
    Pop $LicenseFile
    ${If} $LicenseFile != ""
      StrCpy $0 '"$SYSDIR\cmd.exe" /d /s /c ""$Root\snc-skills-server\${LAUNCH_SCRIPT}" --license "$LicenseFile" $Params"'
    ${EndIf}
  ${EndIf}
!else
  StrCpy $0 '"$SYSDIR\cmd.exe" /d /s /c ""$Root\snc-skills-server\${LAUNCH_SCRIPT}" $Params"'
!endif
  ; The console window shows install progress and any mirror questions; the script pauses on errors.
  ClearErrors
  ExecWait $0 $1
  ${If} ${Errors}
    MessageBox MB_ICONSTOP|MB_OK "실행 명령을 열 수 없습니다: $Root\snc-skills-server\${LAUNCH_SCRIPT}"
    SetErrorLevel 1
  ${ElseIf} $1 != 0
    SetErrorLevel $1
  ${EndIf}
SectionEnd
