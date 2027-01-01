; Open the mini window in the interactive user's session after sign-in.
; Capture the previous installation before the upgrade removes the old version.
!define CAMPFIRE_RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define CAMPFIRE_RUN_NAME "app.campfire.downloads"
!define CAMPFIRE_CHROME "Software\Google\Chrome\NativeMessagingHosts\app.campfire.downloads"
!define CAMPFIRE_EDGE "Software\Microsoft\Edge\NativeMessagingHosts\app.campfire.downloads"
!macro customInit
  Var /GLOBAL oldCampfirePath
  ReadRegStr $oldCampfirePath HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation"
!macroend

!macro customInstall
  ; Make the helper discoverable. Each user enables the extension in their browser.
  WriteRegStr HKCU "${CAMPFIRE_CHROME}" "" "$INSTDIR\resources\native-host.json"
  WriteRegStr HKCU "${CAMPFIRE_EDGE}" "" "$INSTDIR\resources\native-host.json"
  ReadRegStr $R0 HKCU "${CAMPFIRE_RUN_KEY}" "${CAMPFIRE_RUN_NAME}"
  ; Never recreate an entry that the user switched off on a previous install.
  ${If} $oldCampfirePath == ""
  ${OrIf} $R0 != ""
    WriteRegStr HKCU "${CAMPFIRE_RUN_KEY}" "${CAMPFIRE_RUN_NAME}" '"$appExe" --startup'
  ${EndIf}
!macroend

!macro customUnInstall
  ${IfNot} ${isUpdated}
    ReadRegStr $R0 HKCU "${CAMPFIRE_CHROME}" ""
    ${If} $R0 == "$INSTDIR\resources\native-host.json"
      DeleteRegKey HKCU "${CAMPFIRE_CHROME}"
    ${EndIf}
    ReadRegStr $R0 HKCU "${CAMPFIRE_EDGE}" ""
    ${If} $R0 == "$INSTDIR\resources\native-host.json"
      DeleteRegKey HKCU "${CAMPFIRE_EDGE}"
    ${EndIf}
    ReadRegStr $R0 HKCU "${CAMPFIRE_RUN_KEY}" "${CAMPFIRE_RUN_NAME}"
    ${If} $R0 == '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --startup'
      DeleteRegValue HKCU "${CAMPFIRE_RUN_KEY}" "${CAMPFIRE_RUN_NAME}"
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${CAMPFIRE_RUN_NAME}"
    ${EndIf}
  ${EndIf}
!macroend
