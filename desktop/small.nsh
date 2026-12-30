; 작은 설치 파일에만 쓰는 단계. 여기서 쓰는 값과 목록은 small.mjs가 앞에 적어 준다.
!include "${PROJECT_DIR}/desktop/installer.nsh"
!ifndef BUILD_UNINSTALLER
Var electronZip

; 쓰던 버전을 건드리기 전에 Electron을 받고, 원본과 같은지 확인한다. 받지 못하면 아무것도 바꾸지 않고 끝낸다.
; 설치 파일 옆에 미리 받아 둔 것이 있으면 그것을 쓴다.
!macro customInit
  InitPluginsDir
  StrCpy $electronZip "$EXEDIR\${ELECTRON_FILE}"
  StrCpy $0 ""
  ${if} ${FileExists} "$electronZip"
    ${StdUtils.HashFile} $0 "SHA2-256" "$electronZip"
  ${endIf}
  ${if} $0 != "${ELECTRON_SHA256}"
    StrCpy $electronZip "$PLUGINSDIR\${ELECTRON_FILE}"
    getElectron:
    inetc::get /CAPTION "${PRODUCT_NAME} 설치" /MODERNPOPUP "" /TRANSLATE "받는 파일:" "받은 양:" "남은 시간:" "속도:" "취소" "${ELECTRON_URL}" "$electronZip" /END
    Pop $0
    ${if} $0 == "Cancelled"
      Quit
    ${endIf}
    ${if} $0 == "OK"
      ${StdUtils.HashFile} $0 "SHA2-256" "$electronZip"
      ${if} $0 != "${ELECTRON_SHA256}"
        StrCpy $0 "받은 파일이 원본과 달라요"
      ${endIf}
    ${endIf}
    ${if} $0 != "${ELECTRON_SHA256}"
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "필요한 파일을 받지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.$\r$\n($0)" /SD IDCANCEL IDRETRY getElectron
      SetErrorLevel 2
      Quit
    ${endIf}
  ${endIf}
!macroend

; 실행 파일에서 이름과 아이콘이 든 자리만 우리 것으로 덮어쓴다.
!macro putPart FILE OFFSET SIZE
  FileOpen $2 "$INSTDIR\small\${FILE}" r
  FileSeek $1 ${OFFSET} SET
  System::Alloc ${SIZE}
  Pop $3
  System::Call "kernel32::ReadFile(p r2, p r3, i ${SIZE}, *i .r4, p 0)"
  System::Call "kernel32::WriteFile(p r1, p r3, i r4, *i .r4, p 0)"
  System::Free $3
  FileClose $2
!macroend

; 우리 파일을 푼 다음에 불린다. Electron을 풀어 합치면 보통 설치 파일로 설치한 것과 똑같아진다.
!macro customFiles_x64
  nsisunz::Unzip "$electronZip" "$INSTDIR"
  Pop $0
  Delete "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  Rename "$INSTDIR\electron.exe" "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  Delete "$INSTDIR\LICENSE.electron.txt"
  Rename "$INSTDIR\LICENSE" "$INSTDIR\LICENSE.electron.txt"
  FileOpen $1 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" a
  !insertmacro putParts
  FileClose $1
  !insertmacro deleteUnused
  RMDir /r "$INSTDIR\small"
  ${StdUtils.HashFile} $0 "SHA2-256" "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${if} $0 != "${EXE_SHA256}"
    MessageBox MB_OK|MB_ICONEXCLAMATION "파일을 푸는 데 실패했어요. 디스크에 1GB쯤 남아 있는지 확인하고 다시 실행해 주세요." /SD IDOK
    SetErrorLevel 2
    Quit
  ${endIf}
!macroend
!endif
