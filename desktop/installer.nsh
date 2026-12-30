; 설치 파일에 더하는 단계. electron-builder가 읽는다.
!include "getProcessInfo.nsh"
Var pid

; 켜져 있으면 묻지 않고 스스로 끄게 한다. 그래도 켜져 있을 때만 원래대로 물어본다.
!macro customCheckAppRunning
  ${if} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    nsExec::Exec /TIMEOUT=15000 `"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --quit`
    Pop $R0
  ${endIf}
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro _CHECK_APP_RUNNING
!macroend

; 완전히 지울 때는 자동 시작과, 코드가 들어 있는 작업본도 지운다. 새 버전으로 바꿀 때는 남긴다.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Dual Lens"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "Dual Lens"
    RMDir /r "$APPDATA\dual-lens\work"
  ${endIf}
!macroend
