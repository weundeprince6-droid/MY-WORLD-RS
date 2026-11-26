; Installateur Windows de « Mon Routeur » (installation en un clic, sans droits administrateur).
; Construction : makensis -DARCH=x64 -DVERSION=1 installateur.nsi
Unicode true
!ifndef ARCH
  !define ARCH x64
!endif
!ifndef VERSION
  !define VERSION 1
!endif
!define NOM "Mon Routeur"
!define CLE "Software\Microsoft\Windows\CurrentVersion\Uninstall\MonRouteur"

Name "${NOM}"
OutFile "dist/Mon-Routeur-Installation-${ARCH}.exe"
InstallDir "$LOCALAPPDATA\Programs\${NOM}"
RequestExecutionLevel user
SetCompressor /SOLID lzma
Icon "icone.ico"
UninstallIcon "icone.ico"
AutoCloseWindow true
ShowInstDetails nevershow

Page instfiles
UninstPage uninstConfirm
UninstPage instfiles
LoadLanguageFile "${NSISDIR}\Contrib\Language files\French.nlf"

Section
  SetOutPath "$INSTDIR"
  ClearErrors
  File "dist/${ARCH}/MonRouteur.exe"
  File "icone.ico"
  WriteUninstaller "$INSTDIR\Desinstaller.exe"
  CreateShortcut "$DESKTOP\${NOM}.lnk" "$INSTDIR\MonRouteur.exe" "" "$INSTDIR\icone.ico"
  CreateShortcut "$SMPROGRAMS\${NOM}.lnk" "$INSTDIR\MonRouteur.exe" "" "$INSTDIR\icone.ico"
  WriteRegStr HKCU "${CLE}" "DisplayName" "${NOM}"
  WriteRegStr HKCU "${CLE}" "DisplayVersion" "1.0.${VERSION}"
  WriteRegStr HKCU "${CLE}" "Publisher" "My World RS"
  WriteRegStr HKCU "${CLE}" "DisplayIcon" "$INSTDIR\icone.ico"
  WriteRegStr HKCU "${CLE}" "UninstallString" '"$INSTDIR\Desinstaller.exe"'
  WriteRegDWORD HKCU "${CLE}" "NoModify" 1
  WriteRegDWORD HKCU "${CLE}" "NoRepair" 1
SectionEnd

; Comme Lecteur Pro : l'application se lance à la fin de l'installation (sauf installation silencieuse).
Function .onInstSuccess
  IfSilent +2
  Exec '"$INSTDIR\MonRouteur.exe"'
FunctionEnd

; routeur.txt (adresse personnalisée) est volontairement conservé.
Section "Uninstall"
  Delete "$INSTDIR\MonRouteur.exe"
  Delete "$INSTDIR\icone.ico"
  Delete "$INSTDIR\Desinstaller.exe"
  Delete "$DESKTOP\${NOM}.lnk"
  Delete "$SMPROGRAMS\${NOM}.lnk"
  DeleteRegKey HKCU "${CLE}"
  RMDir "$INSTDIR"
SectionEnd
