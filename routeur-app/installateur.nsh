; Retire la première version (celle qui ouvrait le navigateur) avant d'installer celle-ci.
!macro customInit
  IfFileExists "$LOCALAPPDATA\Programs\Mon Routeur\Desinstaller.exe" 0 +4
  ExecWait '"$LOCALAPPDATA\Programs\Mon Routeur\Desinstaller.exe" /S _?=$LOCALAPPDATA\Programs\Mon Routeur'
  Delete "$LOCALAPPDATA\Programs\Mon Routeur\Desinstaller.exe"
  RMDir "$LOCALAPPDATA\Programs\Mon Routeur"
!macroend

; Pendant une mise à jour, le lien monrouteur:// est conservé.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "Software\Classes\monrouteur"
  ${endif}
!macroend
