; Open the mini window in the interactive user's session after sign-in.
; Capture the previous installation before the upgrade removes the old version.
!define CAMPFIRE_RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define CAMPFIRE_RUN_NAME "app.campfire.downloads"
!macro customInit
  Var /GLOBAL oldCampfirePath
  ReadRegStr $oldCampfirePath HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation"
!macroend

!macro customInstall
  ReadRegStr $R0 HKCU "${CAMPFIRE_RUN_KEY}" "${CAMPFIRE_RUN_NAME}"
  ; Never recreate an entry that the user switched off on a previous install.
  ${If} $oldCampfirePath == ""
  ${OrIf} $R0 != ""
    WriteRegStr HKCU "${CAMPFIRE_RUN_KEY}" "${CAMPFIRE_RUN_NAME}" '"$appExe" --startup'
  ${EndIf}
!macroend

!macro customUnInstall
  ${IfNot} ${isUpdated}
    ReadRegStr $R0 HKCU "${CAMPFIRE_RUN_KEY}" "${CAMPFIRE_RUN_NAME}"
    ${If} $R0 == '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --startup'
      DeleteRegValue HKCU "${CAMPFIRE_RUN_KEY}" "${CAMPFIRE_RUN_NAME}"
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${CAMPFIRE_RUN_NAME}"
    ${EndIf}
  ${EndIf}
!macroend
