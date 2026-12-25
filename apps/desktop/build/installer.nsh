!include "${__FILEDIR__}\closing.nsh"

; The working copy has links to the person's models and renders. Only our own code removes it, because it takes the links away first.
; The person's folder and the state of the studio stay. An update comes through here too and must leave everything alone.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ; The variable is for tests, see src/place.ts.
    ReadEnvStr $1 GENESIS_APP_DATA
    ${if} $1 == ""
      StrCpy $1 "$LOCALAPPDATA\Genesis Studio"
    ${endIf}
    ${if} ${FileExists} "$1\studio\package.json"
      nsExec::Exec '"$INSTDIR\resources\studio\node\node.exe" --no-warnings "$INSTDIR\resources\studio\app\clean.ts" "$1"'
      Pop $0
    ${endIf}
  ${endIf}
!macroend
