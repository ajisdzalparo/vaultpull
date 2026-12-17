!macro customInstall
  CreateShortCut "$SMPROGRAMS\Uninstall VaultPull.lnk" "$INSTDIR\${UNINSTALL_FILENAME}" "/currentuser"
!macroend

!macro customUnInstall
  Delete "$SMPROGRAMS\Uninstall VaultPull.lnk"
!macroend
