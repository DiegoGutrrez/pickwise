; Included by electron-builder in the NSIS installer and uninstaller.

; The installer keeps a copy of itself in %LOCALAPPDATA%\pickwise-updater, where updates are downloaded
; too, and the stock uninstaller leaves the folder behind. The user's data, in %APPDATA%\pickwise, stays.
!macro customUnInstall
  ; An update runs the old uninstaller, with the new installer in that folder.
  ${ifNot} ${isUpdated}
  ; The copy is always in the current user's folder, also after an install for all users.
  ${if} $installMode == "all"
    SetShellVarContext current
  ${endif}
  RMDir /r "$LOCALAPPDATA\pickwise-updater"
  ${if} $installMode == "all"
    SetShellVarContext all
  ${endif}
  ${endif}
!macroend
