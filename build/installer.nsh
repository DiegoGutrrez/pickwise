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

; ── The window of an update (D-164) ──────────────────────────────────────────────────────────────────
;
; An update runs this installer silent, and with Pickwise closed nothing told how it was going. When Pickwise
; asked for it, the installer shows itself as the small window of src/infrastructure/electron/update-window.ts,
; in the same place and with the same look (the `.updating` styles): what changes in one changes in the other.
; An update of an install for all users stays silent, because it has to start again as administrator.

!ifndef BUILD_UNINSTALLER

!define UPDATE_TITLE "Updating Pickwise" ; UPDATE_WINDOW_TITLE
!define UPDATE_WIDTH 420 ; UPDATE_WINDOW_SIZE
!define UPDATE_HEIGHT 200
!define UPDATE_BACKGROUND 24282E ; --color-bg
!define UPDATE_TEXT ECEEF1 ; --color-text
!define UPDATE_MUTED 8E959F ; --color-muted
; Windows wants these two as BGR.
!define UPDATE_BAR 0x9AE03F ; the green of the logo
!define UPDATE_BAR_EMPTY 0x49403A ; --color-line
!define ELECTRON_WINDOW "Chrome_WidgetWin_1"

Var showsUpdate
Var updateX
Var updateY
Var updateW
Var updateH
Var updatePage
Var updateBar
Var updateUnpackBar
Var updateNsisBar
Var updateStatus

!define MUI_CUSTOMFUNCTION_GUIINIT updateWindowInit

; A length of the design, in pixels of this screen.
!macro updatePx OUT LENGTH
  IntOp ${OUT} ${LENGTH} * $updateW
  IntOp ${OUT} ${OUT} / ${UPDATE_WIDTH}
!macroend

!macro updatePlace HANDLE X Y W H
  !insertmacro updatePx $R1 ${X}
  !insertmacro updatePx $R2 ${Y}
  !insertmacro updatePx $R3 ${W}
  !insertmacro updatePx $R4 ${H}
  System::Call 'user32::SetWindowPos(p${HANDLE}, p0, iR1, iR2, iR3, iR4, i0x34)' ; no z-order, frame changed
!macroend

; A centred line of text, or the logo with SS_BITMAP.
!macro updateStatic OUT TEXT STYLE
  System::Call 'user32::CreateWindowEx(i0, t"STATIC", t"${TEXT}", i${STYLE}, i0, i0, i0, i0, p$updatePage, p0, p0, p0)p.s'
  Pop ${OUT}
!macroend

!macro updateFont HANDLE SIZE WEIGHT
  !insertmacro updatePx $R1 -${SIZE}
  System::Call 'gdi32::CreateFont(iR1, i0, i0, i0, i${WEIGHT}, i0, i0, i0, i1, i0, i0, i5, i0, t"Segoe UI")p.R2'
  SendMessage ${HANDLE} ${WM_SETFONT} $R2 1
!macroend

; Only a bar without the Windows theme takes colours. It has an edge of one pixel, which is cut out. The marks go
; from 0 to 30000, as NSIS counts.
!macro updateBarNew OUT X W
  System::Call 'user32::CreateWindowEx(i0, t"msctls_progress32", t"", i0x44000001, i0, i0, i0, i0, p$updatePage, p0, p0, p0)p.s'
  Pop ${OUT}
  System::Call 'uxtheme::SetWindowTheme(p${OUT}, w" ", w" ")'
  System::Call 'user32::SetWindowLong(p${OUT}, i-16, i0x44000001)' ; smooth, and without the borders it gives itself
  System::Call 'user32::SetWindowLong(p${OUT}, i-20, i0)'
  SendMessage ${OUT} 0x406 0 30000 ; PBM_SETRANGE32
  SendMessage ${OUT} 0x409 0 ${UPDATE_BAR} ; PBM_SETBARCOLOR
  SendMessage ${OUT} 0x2001 0 ${UPDATE_BAR_EMPTY} ; PBM_SETBKCOLOR
  !insertmacro updatePx $R1 ${X}
  !insertmacro updatePx $R2 124
  !insertmacro updatePx $R3 ${W}
  !insertmacro updatePx $R4 6
  IntOp $R5 $R3 + 1
  IntOp $R6 $R4 + 1
  System::Call 'gdi32::CreateRectRgn(i1, i1, iR5, iR6)p.R7'
  System::Call 'user32::SetWindowRgn(p${OUT}, pR7, i0)'
  IntOp $R1 $R1 - 1
  IntOp $R2 $R2 - 1
  IntOp $R3 $R3 + 2
  IntOp $R4 $R4 + 2
  System::Call 'user32::SetWindowPos(p${OUT}, p0, iR1, iR2, iR3, iR4, i0x34)'
!macroend

; Touches no register nor the error flag: the installer still needs them where this goes.
!macro updateProgress HUNDREDS
  SendMessage $updateBar 0x402 ${HUNDREDS}00 0 ; PBM_SETPOS
  SendMessage $updateBar 0x402 ${HUNDREDS}00 0 ; twice, or the bar would still be on its way
!macroend

!macro updateHide PARENT ID
  GetDlgItem $R0 ${PARENT} ${ID}
  ShowWindow $R0 ${SW_HIDE}
!macroend

!macro customHeader
  ; Pickwise waits for this to close, so there is always a window on the screen.
  Function closePickwiseWindow
    FindWindow $R0 "${ELECTRON_WINDOW}" "${UPDATE_TITLE}"
    ${if} $R0 <> 0
      System::Call 'user32::PostMessage(pR0, i${WM_CLOSE}, p0, p0)'
    ${endIf}
  FunctionEnd

  ; The frame of the installer, before it shows.
  Function updateWindowInit
    ${if} $showsUpdate != 1
      Return
    ${endIf}
    ; Where the window of Pickwise is; a version without it (up to 0.0.4) says nothing.
    ReadEnvStr $updateX PICKWISE_UPDATE_X
    ReadEnvStr $updateY PICKWISE_UPDATE_Y
    ReadEnvStr $updateW PICKWISE_UPDATE_W
    ReadEnvStr $updateH PICKWISE_UPDATE_H
    ${if} $updateW < 100
      System::Call 'user32::GetDpiForSystem()i.R0'
      ${if} $R0 < 96
        StrCpy $R0 96
      ${endIf}
      IntOp $updateW ${UPDATE_WIDTH} * $R0
      IntOp $updateW $updateW / 96
      IntOp $updateH ${UPDATE_HEIGHT} * $R0
      IntOp $updateH $updateH / 96
      System::Call 'user32::GetSystemMetrics(i0)i.R0'
      System::Call 'user32::GetSystemMetrics(i1)i.R1'
      IntOp $updateX $R0 - $updateW
      IntOp $updateX $updateX / 2
      IntOp $updateY $R1 - $updateH
      IntOp $updateY $updateY / 2
    ${endIf}

    ; Everything the wizard has around its page.
    !insertmacro updateHide $HWNDPARENT 1
    !insertmacro updateHide $HWNDPARENT 2
    !insertmacro updateHide $HWNDPARENT 3
    !insertmacro updateHide $HWNDPARENT 1028
    !insertmacro updateHide $HWNDPARENT 1034
    !insertmacro updateHide $HWNDPARENT 1035
    !insertmacro updateHide $HWNDPARENT 1036
    !insertmacro updateHide $HWNDPARENT 1037
    !insertmacro updateHide $HWNDPARENT 1038
    !insertmacro updateHide $HWNDPARENT 1039
    !insertmacro updateHide $HWNDPARENT 1045
    !insertmacro updateHide $HWNDPARENT 1046
    !insertmacro updateHide $HWNDPARENT 1256

    SetCtlColors $HWNDPARENT "" ${UPDATE_BACKGROUND}
    System::Call 'user32::SetWindowLong(p$HWNDPARENT, i-16, i0x82000000)' ; a popup without a frame
    System::Call 'user32::SetWindowLong(p$HWNDPARENT, i-20, i0x00040000)' ; in the taskbar
    System::Call 'dwmapi::DwmSetWindowAttribute(p$HWNDPARENT, i33, *i2, i4)' ; round corners, in Windows 11
    System::Call 'user32::SetWindowPos(p$HWNDPARENT, p0, i$updateX, i$updateY, i$updateW, i$updateH, i0x20)'
  FunctionEnd

  ; The page with the progress.
  Function updatePageShow
    ${if} $showsUpdate != 1
      Return
    ${endIf}
    FindWindow $updatePage "#32770" "" $HWNDPARENT
    SetCtlColors $updatePage "" ${UPDATE_BACKGROUND}
    !insertmacro updatePlace $updatePage 0 0 ${UPDATE_WIDTH} ${UPDATE_HEIGHT}
    !insertmacro updateHide $updatePage 1006
    !insertmacro updateHide $updatePage 1016
    !insertmacro updatePlace $R0 0 0 0 0 ; the list, even hidden, erases what is over it
    !insertmacro updateHide $updatePage 1027

    ; NSIS counts instructions in its bar, and 7-Zip starts the same one again from zero. For one that only goes
    ; forward, that one is hidden and there are two of ours, one over the other: the steps (5%, 20% without the old
    ; version, 90% with the new one in its place, 100%) and the unpacking, which 7-Zip fills, from 20 to 70%.
    GetDlgItem $updateNsisBar $updatePage 1004
    ShowWindow $updateNsisBar ${SW_HIDE}
    !insertmacro updateBarNew $updateUnpackBar 108 170
    !insertmacro updateBarNew $updateBar 40 340
    ShowWindow $updateBar ${SW_SHOW}
    !insertmacro updateProgress 15 ; 5%

    InitPluginsDir
    !insertmacro updatePx $R5 100
    ${if} $R5 >= 175
      File "/oname=$PLUGINSDIR\update-logo.bmp" "${BUILD_RESOURCES_DIR}\update-logo-200.bmp"
    ${elseIf} $R5 >= 138
      File "/oname=$PLUGINSDIR\update-logo.bmp" "${BUILD_RESOURCES_DIR}\update-logo-150.bmp"
    ${elseIf} $R5 >= 113
      File "/oname=$PLUGINSDIR\update-logo.bmp" "${BUILD_RESOURCES_DIR}\update-logo-125.bmp"
    ${else}
      File "/oname=$PLUGINSDIR\update-logo.bmp" "${BUILD_RESOURCES_DIR}\update-logo-100.bmp"
    ${endIf}
    !insertmacro updatePx $R3 176
    !insertmacro updatePx $R4 25
    System::Call 'user32::LoadImage(p0, t"$PLUGINSDIR\update-logo.bmp", i0, iR3, iR4, i0x10)p.R6'
    !insertmacro updateStatic $R0 "" 0x5000000E
    SendMessage $R0 0x172 0 $R6 ; STM_SETIMAGE
    !insertmacro updatePlace $R0 122 42 176 25

    !insertmacro updateStatic $R0 "Updating to ${VERSION}" 0x50000001
    SetCtlColors $R0 ${UPDATE_TEXT} ${UPDATE_BACKGROUND}
    !insertmacro updateFont $R0 16 600
    !insertmacro updatePlace $R0 40 86 340 22

    !insertmacro updateStatic $updateStatus "Installing…" 0x50000001
    SetCtlColors $updateStatus ${UPDATE_MUTED} ${UPDATE_BACKGROUND}
    !insertmacro updateFont $updateStatus 13 400
    !insertmacro updatePlace $updateStatus 40 142 340 20

    SendMessage $HWNDPARENT ${WM_SETTEXT} 0 "STR:${UPDATE_TITLE}"
    ShowWindow $HWNDPARENT ${SW_SHOW}
    Call closePickwiseWindow
  FunctionEnd
!macroend

!macro customInit
  StrCpy $showsUpdate 0
  ${if} ${isUpdated}
    ${if} ${isForceRun}
    ${andIf} ${Silent}
    ${andIf} $hasPerMachineInstallation == "0"
      StrCpy $showsUpdate 1
      SetSilent normal
      ; Sharp, and in the same pixels as the window of Pickwise on any screen.
      System::Call 'user32::SetProcessDpiAwarenessContext(p-3)'
    ${else}
      Call closePickwiseWindow
    ${endIf}
  ${endIf}
!macroend

; It is already known for whom it is installed: that page is not shown.
!macro customInstallMode
  ${if} $showsUpdate == 1
    StrCpy $isForceCurrentInstall "1"
  ${endIf}
!macroend

; Right before the page with the progress.
!macro customPageAfterChangeDir
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW updatePageShow
!macroend

; Once the old version is out. electron-builder leaves its own check out when this exists, so it is repeated here.
!macro customUnInstallCheck
  ${if} $showsUpdate == 1
    !insertmacro updateProgress 60 ; 20%
    ; NSIS already has its bar, but 7-Zip looks for it now, by its ID.
    System::Call 'user32::SetWindowLong(p$updateNsisBar, i-12, i0)'
    System::Call 'user32::SetWindowLong(p$updateUnpackBar, i-12, i1004)'
    System::Call 'user32::SetWindowPos(p$updateUnpackBar, p0, i0, i0, i0, i0, i0x53)' ; shown, over ours
  ${endIf}
  ${if} ${errors}
    DetailPrint `Uninstall was not successful. Not able to launch uninstaller!`
    Return
  ${endIf}
  ${if} $R0 != 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(uninstallFailed): $R0"
    DetailPrint `Uninstall was not successful. Uninstaller error code: $R0.`
    SetErrorLevel 2
    Quit
  ${endIf}
!macroend

; Once the new version is unpacked and in its place.
!macro customFiles_x64
  ${if} $showsUpdate == 1
    !insertmacro updateProgress 270 ; 90%
    ShowWindow $updateUnpackBar ${SW_HIDE}
  ${endIf}
!macroend

; The last thing the installer does. It stays until the new Pickwise shows.
!macro customInstall
  ${if} $showsUpdate == 1
    SendMessage $updateStatus ${WM_SETTEXT} 0 "STR:Opening Pickwise…"
    !insertmacro updateProgress 300 ; 100%
    ${StdUtils.ExecShellAsUser} $R0 "$launchLink" "open" "--updated"
    StrCpy $R1 0
    ${do}
      Sleep 100
      IntOp $R1 $R1 + 1
      FindWindow $R0 "${ELECTRON_WINDOW}" "Pickwise ${VERSION}"
      System::Call 'user32::IsWindowVisible(pR0)i.R2'
      ${if} $R2 <> 0
        ${break}
      ${endIf}
    ${loopUntil} $R1 >= 150
    !insertmacro quitSuccess
  ${endIf}
!macroend

!endif
