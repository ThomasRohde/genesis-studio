; The usual check ends an open app by force, and work that is not saved could be lost. This one asks the person to close it and ends nothing.
; An update starts while the app still closes its windows, so it waits for that first.
!macro customCheckAppRunning
  !insertmacro IS_POWERSHELL_AVAILABLE
  StrCpy $R1 0
  lookAgain:
    !insertmacro FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
    ${if} $R0 == 0
      ${if} ${isUpdated}
      ${andIf} $R1 < 40
        IntOp $R1 $R1 + 1
        Sleep 500
        Goto lookAgain
      ${endIf}
      MessageBox MB_RETRYCANCEL|MB_ICONINFORMATION|MB_SETFOREGROUND "${PRODUCT_NAME} is open.$\r$\n$\r$\nSave your work, close all its windows, and then press Retry. Nothing has changed yet." /SD IDCANCEL IDRETRY lookAgain
      SetErrorLevel 3
      Quit
    ${endIf}
!macroend
