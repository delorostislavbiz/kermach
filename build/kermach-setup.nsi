; t1268: установщик Kermach-Setup.exe. Собирает build\make-setup.js — сам makensis не звать: пути и версию передаёт он.
; Ставит в %LOCALAPPDATA%\Programs\<NAME> без прав администратора (как Орка: Programs\orca), ярлыки на рабочем столе и в «Пуске»,
; запись в «Приложения» Windows (HKCU …\Uninstall\<NAME>). Удаление чистит папку программы, ярлыки и запись;
; папку данных %APPDATA%\TERMINALUS не трогает (d501: проекты, вкладки, настройки остаются).
; Обновление поверх (t1269): Kermach из папки установки запущен (окно или демон) — вопрос «агенты прервутся» (в /S — отказ с кодом 4,
; t1362; /S /CLOSEAPP — без окна, согласие по умолчанию), остановка через build\update-stop.js (журнал update.log в папке данных), старый код resources\app
; заменяется целиком, новая версия ставится и в /S запускается сама. Проекты, вкладки, настройки — в папке данных, установка их не трогает.
; Сбой после остановки (t1624): старая версия запускается снова, причина — в update.log и в окне установщика. В тихом режиме NSIS сам
; пропускает занятый файл и выходит как при успехе, поэтому: проверка перед записью (update-stop.js ready), SetOverwrite try с проверкой
; ошибки, новый код распаковывается рядом (resources\app.new) и подменяет старый последним шагом.
; Параметры (makensis /D): NAME — имя папки, ярлыков и ключа (проба собирает Kermach-t1268, чтобы не задеть ярлык Ростислава),
; VERSION, APPDIR (папка app с Kermach.exe — берутся файлы Electron), SRCDIR (src — код программы), ICON, OUTFILE,
; STOPJS (build\update-stop.js), FILELIST — список удаления: Delete и RMDir /r того, что кладёт установка, верхний уровень папки.

Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma
RequestExecutionLevel user

!ifndef NAME
  !define NAME "Kermach"
!endif
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${NAME}"
; ID уведомлений — тот, что Electron берёт сам (src\main\notify.js toastId): ярлык «Пуска» с тем же ID.
; [kermach-next] AUMID, DATANAME and DISPLAY come from make-setup.js; the defaults are the stable values.
!ifndef AUMID
  !define AUMID "electron.app.Kermach"
!endif
; Data dir name under %APPDATA% (daemon\platform.js appName): the installer only reads the UI language from it.
!ifndef DATANAME
  !define DATANAME "Kermach"
!endif
; Name of the shortcuts and of the "Apps" entry.
!ifndef DISPLAY
  !define DISPLAY "${NAME}"
!endif

; WinShell (AUMID ярлыка) — из nsis-resources electron-builder, путь даёт make-setup.js.
!addplugindir /x86-unicode "${PLUGINDIR}"
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"
!insertmacro GetParameters
!insertmacro GetOptions
!insertmacro un.GetParameters
!insertmacro un.GetOptions

Name "Kermach"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\${NAME}"
; Обновление ставится туда же, где стоит прежняя версия. /D= сильнее (проба ставит в свою папку).
InstallDirRegKey HKCU "${UNKEY}" "InstallLocation"
Icon "${ICON}"
UninstallIcon "${ICON}"
BrandingText "Kermach ${VERSION}"

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_FINISHPAGE_RUN "$INSTDIR\Kermach.exe"
!define MUI_FINISHPAGE_RUN_TEXT "$(S_RUN)"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Russian"
!insertmacro MUI_LANGUAGE "Ukrainian"
!insertmacro MUI_LANGUAGE "German"

; t1649: тексты установщика на четырёх языках программы (ru, uk, en, de). Английский вставлен первым: он умолчание для прочих языков системы (как sysLang в settings.js).
; Язык: lang из settings.json папки данных (пусто — русский); поля нет — язык системы (NSIS берёт его сам). /LANG=xx и /DATADIR= — для пробы.
LangString S_RUN ${LANG_ENGLISH} "Start Kermach"
LangString S_RUN ${LANG_RUSSIAN} "Запустить Kermach"
LangString S_RUN ${LANG_UKRAINIAN} "Запустити Kermach"
LangString S_RUN ${LANG_GERMAN} "Kermach starten"
LangString S_DO_DEFAULT ${LANG_ENGLISH} "Close the program that may be holding the files (often an antivirus) and click 'Check for updates' in the settings again."
LangString S_DO_DEFAULT ${LANG_RUSSIAN} "Закройте программу, которая могла занять файлы (часто это антивирус), и снова нажмите «Проверить обновления» в настройках."
LangString S_DO_DEFAULT ${LANG_UKRAINIAN} "Закрийте програму, яка могла зайняти файли (часто це антивірус), і знову натисніть «Перевірити оновлення» в налаштуваннях."
LangString S_DO_DEFAULT ${LANG_GERMAN} "Schließen Sie das Programm, das die Dateien belegen könnte (oft ein Virenscanner), und klicken Sie in den Einstellungen erneut auf „Nach Updates suchen“."
LangString S_DO_STOP ${LANG_ENGLISH} "Close it with the 'Stop all' button in the Projects window and click 'Check for updates' in the settings again."
LangString S_DO_STOP ${LANG_RUSSIAN} "Закройте её кнопкой «Остановить всё» в окне «Проекты» и снова нажмите «Проверить обновления» в настройках."
LangString S_DO_STOP ${LANG_UKRAINIAN} "Закрийте її кнопкою «Зупинити все» у вікні «Проєкти» і знову натисніть «Перевірити оновлення» в налаштуваннях."
LangString S_DO_STOP ${LANG_GERMAN} "Beenden Sie es mit der Schaltfläche „Alles stoppen“ im Fenster „Projekte“ und klicken Sie in den Einstellungen erneut auf „Nach Updates suchen“."
LangString S_DO_DISK ${LANG_ENGLISH} "Free up disk space and click 'Check for updates' in the settings again."
LangString S_DO_DISK ${LANG_RUSSIAN} "Освободите место на диске и снова нажмите «Проверить обновления» в настройках."
LangString S_DO_DISK ${LANG_UKRAINIAN} "Звільніть місце на диску і знову натисніть «Перевірити оновлення» в налаштуваннях."
LangString S_DO_DISK ${LANG_GERMAN} "Schaffen Sie Speicherplatz und klicken Sie in den Einstellungen erneut auf „Nach Updates suchen“."
LangString S_FAIL_NOSTART ${LANG_ENGLISH} "Kermach was not updated: $FailWhy.$\r$\n$\r$\nThe previous version could not be started. Your projects, tabs and settings are intact.$\r$\nDownload the installer again from github.com/delorostislavbiz/kermach/releases and run it.$\r$\n$\r$\nDetails: the update.log file in the program's data folder."
LangString S_FAIL_NOSTART ${LANG_RUSSIAN} "Kermach не обновился: $FailWhy.$\r$\n$\r$\nПрежнюю версию запустить не удалось. Проекты, вкладки и настройки на месте.$\r$\nСкачайте установщик заново на странице github.com/delorostislavbiz/kermach/releases и запустите его.$\r$\n$\r$\nПодробности: файл update.log в папке данных программы."
LangString S_FAIL_NOSTART ${LANG_UKRAINIAN} "Kermach не оновився: $FailWhy.$\r$\n$\r$\nПопередню версію запустити не вдалося. Проєкти, вкладки та налаштування на місці.$\r$\nЗавантажте установник знову зі сторінки github.com/delorostislavbiz/kermach/releases і запустіть його.$\r$\n$\r$\nПодробиці: файл update.log у папці даних програми."
LangString S_FAIL_NOSTART ${LANG_GERMAN} "Kermach wurde nicht aktualisiert: $FailWhy.$\r$\n$\r$\nDie vorherige Version ließ sich nicht starten. Projekte, Tabs und Einstellungen sind unverändert.$\r$\nLaden Sie das Installationsprogramm erneut von github.com/delorostislavbiz/kermach/releases herunter und starten Sie es.$\r$\n$\r$\nDetails: Datei update.log im Datenordner des Programms."
LangString S_FAIL_STARTED ${LANG_ENGLISH} "Kermach was not updated: $FailWhy.$\r$\n$\r$\nThe previous version is running again. Your projects, tabs and settings are intact.$\r$\n$FailDo$\r$\n$\r$\nDetails: the update.log file in the program's data folder."
LangString S_FAIL_STARTED ${LANG_RUSSIAN} "Kermach не обновился: $FailWhy.$\r$\n$\r$\nПрежняя версия запущена снова. Проекты, вкладки и настройки на месте.$\r$\n$FailDo$\r$\n$\r$\nПодробности: файл update.log в папке данных программы."
LangString S_FAIL_STARTED ${LANG_UKRAINIAN} "Kermach не оновився: $FailWhy.$\r$\n$\r$\nПопередню версію запущено знову. Проєкти, вкладки та налаштування на місці.$\r$\n$FailDo$\r$\n$\r$\nПодробиці: файл update.log у папці даних програми."
LangString S_FAIL_STARTED ${LANG_GERMAN} "Kermach wurde nicht aktualisiert: $FailWhy.$\r$\n$\r$\nDie vorherige Version läuft wieder. Projekte, Tabs und Einstellungen sind unverändert.$\r$\n$FailDo$\r$\n$\r$\nDetails: Datei update.log im Datenordner des Programms."
LangString S_ASK ${LANG_ENGLISH} "Kermach is running.$\r$\n$\r$\nTo update, the program and the terminal daemon will be stopped. The agents' work will be interrupted.$\r$\nTabs return when the new version starts, and so do Claude conversations.$\r$\n$\r$\nStop Kermach and update?"
LangString S_ASK ${LANG_RUSSIAN} "Kermach сейчас запущен.$\r$\n$\r$\nДля обновления программа и демон терминалов будут остановлены. Работа агентов прервётся.$\r$\nВкладки вернутся при запуске новой версии, разговоры Claude — тоже.$\r$\n$\r$\nОстановить Kermach и обновить?"
LangString S_ASK ${LANG_UKRAINIAN} "Kermach зараз запущено.$\r$\n$\r$\nДля оновлення програму та демон терміналів буде зупинено. Робота агентів перерветься.$\r$\nВкладки повернуться під час запуску нової версії, розмови Claude — теж.$\r$\n$\r$\nЗупинити Kermach і оновити?"
LangString S_ASK ${LANG_GERMAN} "Kermach läuft gerade.$\r$\n$\r$\nFür das Update werden das Programm und der Terminal-Daemon beendet. Die Arbeit der Agenten wird unterbrochen.$\r$\nDie Tabs kehren beim Start der neuen Version zurück, die Claude-Gespräche ebenfalls.$\r$\n$\r$\nKermach beenden und aktualisieren?"
LangString S_STOPPING ${LANG_ENGLISH} "Stopping Kermach…"
LangString S_STOPPING ${LANG_RUSSIAN} "Останавливаю Kermach…"
LangString S_STOPPING ${LANG_UKRAINIAN} "Зупиняю Kermach…"
LangString S_STOPPING ${LANG_GERMAN} "Kermach wird beendet…"
LangString S_UN_RUNNING ${LANG_ENGLISH} "Kermach is running. Close the program and its agents, then uninstall again."
LangString S_UN_RUNNING ${LANG_RUSSIAN} "Kermach запущен. Закройте программу и её агентов, потом удалите снова."
LangString S_UN_RUNNING ${LANG_UKRAINIAN} "Kermach запущено. Закрийте програму та її агентів, потім видаліть знову."
LangString S_UN_RUNNING ${LANG_GERMAN} "Kermach läuft. Beenden Sie das Programm und seine Agenten und deinstallieren Sie dann erneut."
LangString S_W_BUSYFILE ${LANG_ENGLISH} "could not replace the file $R1: it is in use"
LangString S_W_BUSYFILE ${LANG_RUSSIAN} "не удалось заменить файл $R1: он занят"
LangString S_W_BUSYFILE ${LANG_UKRAINIAN} "не вдалося замінити файл $R1: він зайнятий"
LangString S_W_BUSYFILE ${LANG_GERMAN} "Die Datei $R1 konnte nicht ersetzt werden: sie ist in Benutzung"
LangString S_W_PUT ${LANG_ENGLISH} "could not install the file $R1"
LangString S_W_PUT ${LANG_RUSSIAN} "не удалось поставить файл $R1"
LangString S_W_PUT ${LANG_UKRAINIAN} "не вдалося поставити файл $R1"
LangString S_W_PUT ${LANG_GERMAN} "Die Datei $R1 konnte nicht installiert werden"
LangString S_W_RB ${LANG_ENGLISH} "could not restore the file $R1: it is in use; the previous copy is in electron.old"
LangString S_W_RB ${LANG_RUSSIAN} "не удалось вернуть файл $R1: он занят; прежняя копия в electron.old"
LangString S_W_RB ${LANG_UKRAINIAN} "не вдалося повернути файл $R1: він зайнятий; попередня копія в electron.old"
LangString S_W_RB ${LANG_GERMAN} "Die Datei $R1 konnte nicht wiederhergestellt werden: sie ist in Benutzung; die vorherige Kopie liegt in electron.old"
LangString S_W_ABORT ${LANG_ENGLISH} "the installation stopped while writing files (a file is in use or the disk is full)"
LangString S_W_ABORT ${LANG_RUSSIAN} "установка оборвалась при записи файлов (файл занят или нет места)"
LangString S_W_ABORT ${LANG_UKRAINIAN} "установлення перервалося під час запису файлів (файл зайнятий або немає місця)"
LangString S_W_ABORT ${LANG_GERMAN} "Die Installation wurde beim Schreiben der Dateien abgebrochen (Datei in Benutzung oder kein Speicherplatz)"
LangString S_W_STOP ${LANG_ENGLISH} "the program could not be stopped completely"
LangString S_W_STOP ${LANG_RUSSIAN} "программу не удалось остановить полностью"
LangString S_W_STOP ${LANG_UKRAINIAN} "програму не вдалося зупинити повністю"
LangString S_W_STOP ${LANG_GERMAN} "Das Programm konnte nicht vollständig beendet werden"
LangString S_W_LOCKED ${LANG_ENGLISH} "the program files are in use by another program"
LangString S_W_LOCKED ${LANG_RUSSIAN} "файлы программы заняты другой программой"
LangString S_W_LOCKED ${LANG_UKRAINIAN} "файли програми зайняті іншою програмою"
LangString S_W_LOCKED ${LANG_GERMAN} "Die Programmdateien werden von einem anderen Programm verwendet"
LangString S_W_DISK ${LANG_ENGLISH} "there is not enough disk space"
LangString S_W_DISK ${LANG_RUSSIAN} "на диске мало места"
LangString S_W_DISK ${LANG_UKRAINIAN} "на диску мало місця"
LangString S_W_DISK ${LANG_GERMAN} "Nicht genug Speicherplatz auf dem Datenträger"
LangString S_W_NEWCODE ${LANG_ENGLISH} "could not write the new program code"
LangString S_W_NEWCODE ${LANG_RUSSIAN} "не удалось записать новый код программы"
LangString S_W_NEWCODE ${LANG_UKRAINIAN} "не вдалося записати новий код програми"
LangString S_W_NEWCODE ${LANG_GERMAN} "Der neue Programmcode konnte nicht geschrieben werden"
LangString S_W_NEWFILES ${LANG_ENGLISH} "could not write the new program files"
LangString S_W_NEWFILES ${LANG_RUSSIAN} "не удалось записать новые файлы программы"
LangString S_W_NEWFILES ${LANG_UKRAINIAN} "не вдалося записати нові файли програми"
LangString S_W_NEWFILES ${LANG_GERMAN} "Die neuen Programmdateien konnten nicht geschrieben werden"
LangString S_W_SWAPCODE ${LANG_ENGLISH} "could not replace the program code folder: a file in it is open"
LangString S_W_SWAPCODE ${LANG_RUSSIAN} "не удалось заменить папку кода программы: в ней открыт файл"
LangString S_W_SWAPCODE ${LANG_UKRAINIAN} "не вдалося замінити папку коду програми: у ній відкритий файл"
LangString S_W_SWAPCODE ${LANG_GERMAN} "Der Programmcode-Ordner konnte nicht ersetzt werden: eine Datei darin ist geöffnet"
LangString S_W_NEWDIR ${LANG_ENGLISH} "could not install the new program code folder"
LangString S_W_NEWDIR ${LANG_RUSSIAN} "не удалось поставить новую папку кода программы"
LangString S_W_NEWDIR ${LANG_UKRAINIAN} "не вдалося поставити нову папку коду програми"
LangString S_W_NEWDIR ${LANG_GERMAN} "Der neue Programmcode-Ordner konnte nicht installiert werden"

VIProductVersion "${VERSION}.0"
!macro VIKEYS LANGNAME DESC
  VIAddVersionKey /LANG=${LANG_${LANGNAME}} "ProductName" "Kermach"
  VIAddVersionKey /LANG=${LANG_${LANGNAME}} "FileDescription" "${DESC}"
  VIAddVersionKey /LANG=${LANG_${LANGNAME}} "FileVersion" "${VERSION}"
  VIAddVersionKey /LANG=${LANG_${LANGNAME}} "ProductVersion" "${VERSION}"
  VIAddVersionKey /LANG=${LANG_${LANGNAME}} "LegalCopyright" "Kermach"
!macroend
!insertmacro VIKEYS RUSSIAN "Установка Kermach"
!insertmacro VIKEYS UKRAINIAN "Встановлення Kermach"
!insertmacro VIKEYS ENGLISH "Kermach setup"
!insertmacro VIKEYS GERMAN "Kermach-Setup"

; Язык выбирает SetLang: /LANG=ru|uk|en|de, иначе поле "lang" из settings.json папки данных (/DATADIR= или %APPDATA%\Kermach).
; Значения поля: "" — русский, "uk", "de", "en" (settings.js sysLang). Поля или файла нет — остаётся язык системы, который NSIS выбрал сам.
Function SetLang
  Push $0
  Push $1
  Push $2
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/LANG=" $1
  IfErrors fromfile
  Goto apply
  fromfile:
  ClearErrors
  ${GetOptions} $0 "/DATADIR=" $1
  IfErrors 0 havedir
  ; Папку данных выбирает программа (src\daemon\platform.js dataDir): data рядом с Kermach.exe (портативный режим), иначе %APPDATA%\Kermach,
  ; иначе прежняя %APPDATA%\TERMINALUS (d466: старое имя читается как запасное).
  StrCpy $1 "$INSTDIR\data"
  IfFileExists "$1\*.*" havedir
  StrCpy $1 "$APPDATA\${DATANAME}"
  IfFileExists "$1\*.*" havedir
  IfFileExists "$APPDATA\TERMINALUS\*.*" 0 havedir
    StrCpy $1 "$APPDATA\TERMINALUS"
  havedir:
  StrCpy $2 ""
  ClearErrors
  FileOpen $0 "$1\settings.json" r
  IfErrors done
  nextline:
  ClearErrors
  FileRead $0 $1
  IfErrors closeit
  ; Только верхний уровень файла: save() пишет его с отступом в два пробела, у вложенных ключей (pluginSettings) отступ больше.
  StrCpy $2 $1 10
  StrCmp $2 '  "lang": ' 0 nextline
  StrCpy $1 $1 4 10
  StrCpy $2 $1 2
  StrCmp $2 '""' lru
  StrCmp $1 '"ru"' lru
  StrCmp $1 '"uk"' luk
  StrCmp $1 '"de"' lde
  StrCpy $2 "en"
  Goto closeit
  lru:
  StrCpy $2 "ru"
  Goto closeit
  luk:
  StrCpy $2 "uk"
  Goto closeit
  lde:
  StrCpy $2 "de"
  closeit:
  FileClose $0
  done:
  StrCpy $1 $2
  apply:
  StrCmp $1 "ru" 0 +3
    StrCpy $LANGUAGE ${LANG_RUSSIAN}
    Goto end
  StrCmp $1 "uk" 0 +3
    StrCpy $LANGUAGE ${LANG_UKRAINIAN}
    Goto end
  StrCmp $1 "de" 0 +3
    StrCpy $LANGUAGE ${LANG_GERMAN}
    Goto end
  StrCmp $1 "en" 0 end
    StrCpy $LANGUAGE ${LANG_ENGLISH}
  end:
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; Проба t1649: сборка с файлом-меткой probe-lang-dump.txt в папке кода пишет в файл /DUMPLANG=<файл> язык и все тексты окон: в тихом режиме окон нет,
; а окно на экран пробе выводить нельзя. В обычной сборке этого кода нет (решает makensis, как с меткой t1634).
!macro DUMPONE N
  FileWriteUTF16LE $1 "${N}=$(${N})$\r$\n"
!macroend
!if /FileExists "${SRCDIR}\probe-lang-dump.txt"
Function DumpLang
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/DUMPLANG=" $2
  IfErrors nodump
  FileOpen $1 "$2" w
  FileWriteWord $1 "65279"
  FileWriteUTF16LE $1 "LANGID=$LANGUAGE$\r$\n"
  !insertmacro DUMPONE S_RUN
  !insertmacro DUMPONE S_DO_DEFAULT
  !insertmacro DUMPONE S_DO_STOP
  !insertmacro DUMPONE S_DO_DISK
  !insertmacro DUMPONE S_FAIL_NOSTART
  !insertmacro DUMPONE S_FAIL_STARTED
  !insertmacro DUMPONE S_ASK
  !insertmacro DUMPONE S_STOPPING
  !insertmacro DUMPONE S_UN_RUNNING
  !insertmacro DUMPONE S_W_BUSYFILE
  !insertmacro DUMPONE S_W_PUT
  !insertmacro DUMPONE S_W_RB
  !insertmacro DUMPONE S_W_ABORT
  !insertmacro DUMPONE S_W_STOP
  !insertmacro DUMPONE S_W_LOCKED
  !insertmacro DUMPONE S_W_DISK
  !insertmacro DUMPONE S_W_NEWCODE
  !insertmacro DUMPONE S_W_NEWFILES
  !insertmacro DUMPONE S_W_SWAPCODE
  !insertmacro DUMPONE S_W_NEWDIR
  FileClose $1
  SetErrorLevel 0
  Quit
  nodump:
FunctionEnd
!endif

Function .onInit
  Call SetLang
FunctionEnd

Function un.onInit
  Call un.SetLang
FunctionEnd

Function un.SetLang
  Push $0
  Push $1
  Push $2
  ${un.GetParameters} $0
  ClearErrors
  ${un.GetOptions} $0 "/LANG=" $1
  IfErrors fromfile
  Goto apply
  fromfile:
  ClearErrors
  ${un.GetOptions} $0 "/DATADIR=" $1
  IfErrors 0 havedir
  ; Папку данных выбирает программа (src\daemon\platform.js dataDir): data рядом с Kermach.exe (портативный режим), иначе %APPDATA%\Kermach,
  ; иначе прежняя %APPDATA%\TERMINALUS (d466: старое имя читается как запасное).
  StrCpy $1 "$INSTDIR\data"
  IfFileExists "$1\*.*" havedir
  StrCpy $1 "$APPDATA\${DATANAME}"
  IfFileExists "$1\*.*" havedir
  IfFileExists "$APPDATA\TERMINALUS\*.*" 0 havedir
    StrCpy $1 "$APPDATA\TERMINALUS"
  havedir:
  StrCpy $2 ""
  ClearErrors
  FileOpen $0 "$1\settings.json" r
  IfErrors done
  nextline:
  ClearErrors
  FileRead $0 $1
  IfErrors closeit
  ; Только верхний уровень файла: save() пишет его с отступом в два пробела, у вложенных ключей (pluginSettings) отступ больше.
  StrCpy $2 $1 10
  StrCmp $2 '  "lang": ' 0 nextline
  StrCpy $1 $1 4 10
  StrCpy $2 $1 2
  StrCmp $2 '""' lru
  StrCmp $1 '"ru"' lru
  StrCmp $1 '"uk"' luk
  StrCmp $1 '"de"' lde
  StrCpy $2 "en"
  Goto closeit
  lru:
  StrCpy $2 "ru"
  Goto closeit
  luk:
  StrCpy $2 "uk"
  Goto closeit
  lde:
  StrCpy $2 "de"
  closeit:
  FileClose $0
  done:
  StrCpy $1 $2
  apply:
  StrCmp $1 "ru" 0 +3
    StrCpy $LANGUAGE ${LANG_RUSSIAN}
    Goto end
  StrCmp $1 "uk" 0 +3
    StrCpy $LANGUAGE ${LANG_UKRAINIAN}
    Goto end
  StrCmp $1 "de" 0 +3
    StrCpy $LANGUAGE ${LANG_GERMAN}
    Goto end
  StrCmp $1 "en" 0 end
    StrCpy $LANGUAGE ${LANG_ENGLISH}
  end:
  Pop $2
  Pop $1
  Pop $0
FunctionEnd


; 1 — перед установкой остановили работавший Kermach: после установки запускаем новую версию (в /S страницы «Готово» нет).
Var Stopped
; 1 — подмена файлов Electron началась: только тогда в electron.old есть что возвращать (t1651).
Var Swapping
; 1 — возврат файла Electron не удался: electron.old не удалять, там единственная прежняя копия.
Var RbFail
; Что случилось: строка для журнала и окна (без двойных кавычек: идёт в командную строку).
Var FailWhy
; Что сделать, если причина особая. Пусто — общий совет.
Var FailDo

; Установка не прошла, а программа уже остановлена. Журнал, запуск старой версии, текст человеку.
; Журнал пишет старый Kermach.exe, он знает папку данных. Не запустился — запись рядом с программой.
Function ReportFailed
  System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", t "1")'
  nsExec::Exec '"$INSTDIR\Kermach.exe" "$PLUGINSDIR\update-stop.js" failed "$INSTDIR" "$FailWhy"'
  Pop $0
  System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", p 0)'
  StrCmp $0 "0" logged
    ClearErrors
    FileOpen $1 "$INSTDIR\update-failed.log" a
    IfErrors logged
    FileSeek $1 0 END
    FileWrite $1 "Kermach update failed, the old version could not write update.log, code $0$\r$\n"
    FileClose $1
  logged:
  StrCpy $2 1
  IfFileExists "$INSTDIR\Kermach.exe" 0 nostart
  ClearErrors
  Exec '"$INSTDIR\Kermach.exe"'
  IfErrors nostart
  StrCpy $2 0
  nostart:
  StrCmp $FailDo "" 0 +2
    StrCpy $FailDo "$(S_DO_DEFAULT)"
  StrCmp $2 "0" started
    StrCpy $3 "$(S_FAIL_NOSTART)"
    Goto say
  started:
    StrCpy $3 "$(S_FAIL_STARTED)"
  say:
  System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", t "1")'
  nsExec::Exec '"$INSTDIR\Kermach.exe" "$PLUGINSDIR\update-stop.js" note "$INSTDIR" "итог сбоя: старая версия $2 (0 — запущена, 1 — не запустилась)"'
  Pop $0
  System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", p 0)'
  ; Окно без /SD: человек нажал «Установить» и ждёт ответа даже в /S.
  ; t1634: окно убирает только пробная сборка, в папке кода которой лежит файл-метка. Решает makensis при сборке: при запуске установщик ничего не проверяет.
  !if ! /FileExists "${SRCDIR}\probe-no-failure-window.txt"
    MessageBox MB_OK|MB_ICONEXCLAMATION "$3"
  !endif
FunctionEnd

; Переименование с повторами: антивирус отпускает только что записанную папку не сразу. $5 — откуда, $6 — куда. На выходе $7: 0 — вышло.
Function RenameRetry
  StrCpy $7 1
  StrCpy $8 0
  again:
  ClearErrors
  Rename "$5" "$6"
  IfErrors 0 renamed
  IntOp $8 $8 + 1
  IntCmp $8 20 done
  Sleep 500
  Goto again
  renamed:
  StrCpy $7 0
  done:
FunctionEnd

; t1651: файлы Electron верхнего уровня: прежние уходят в electron.old, новые из electron.new встают на их места. На выходе $7: 0 — вышло.
; Имена берутся из electron.new, поэтому чужие файлы в общей папке установки не задеваются. При сбое $FailWhy назван, дальше .onInstFailed возвращает всё.
Function SwapElectron
  FindFirst $R0 $R1 "$INSTDIR\electron.new\*.*"
  nextfile:
  StrCmp $R1 "" alldone
  StrCmp $R1 "." skipfile
  StrCmp $R1 ".." skipfile
  IfFileExists "$INSTDIR\$R1" 0 noprev
    StrCpy $5 "$INSTDIR\$R1"
    StrCpy $6 "$INSTDIR\electron.old\$R1"
    Call RenameRetry
    StrCmp $7 "0" noprev
    StrCpy $FailWhy "$(S_W_BUSYFILE)"
    Goto failed
  noprev:
  StrCpy $5 "$INSTDIR\electron.new\$R1"
  StrCpy $6 "$INSTDIR\$R1"
  Call RenameRetry
  StrCmp $7 "0" skipfile
  StrCpy $FailWhy "$(S_W_PUT)"
  Goto failed
  skipfile:
  FindNext $R0 $R1
  Goto nextfile
  alldone:
  FindClose $R0
  StrCpy $7 0
  Return
  failed:
  FindClose $R0
  StrCpy $7 1
FunctionEnd

; t1651: вернуть файлы Electron из electron.old: новый файл с тем же именем убирается, старый встаёт обратно. Нет electron.old — ничего не делает.
Function RollbackElectron
  IfFileExists "$INSTDIR\electron.old\*.*" 0 rbdone
  FindFirst $R0 $R1 "$INSTDIR\electron.old\*.*"
  rbnext:
  StrCmp $R1 "" rbend
  StrCmp $R1 "." rbskip
  StrCmp $R1 ".." rbskip
  IfFileExists "$INSTDIR\$R1\*.*" 0 rbfile
    RMDir /r "$INSTDIR\$R1"
    Goto rbmove
  rbfile:
  Delete "$INSTDIR\$R1"
  rbmove:
  StrCpy $5 "$INSTDIR\electron.old\$R1"
  StrCpy $6 "$INSTDIR\$R1"
  Call RenameRetry
  StrCmp $7 "0" rbskip
    StrCpy $RbFail 1
    StrCpy $FailWhy "$(S_W_RB)"
  rbskip:
  FindNext $R0 $R1
  Goto rbnext
  rbend:
  FindClose $R0
  StrCmp $RbFail "1" rbdone
  RMDir /r "$INSTDIR\electron.old"
  rbdone:
  RMDir /r "$INSTDIR\electron.new"
FunctionEnd

; Установка оборвалась. Код и Electron возвращаются к старой версии (t1651): остаётся целая старая версия, а не смесь.
Function .onInstFailed
  ; Сначала код (сбой между двумя переименованиями), потом Electron. Работает и без остановки программы.
  IfFileExists "$INSTDIR\resources\app\*.*" clean
  IfFileExists "$INSTDIR\resources\app.old\*.*" 0 clean
    StrCpy $5 "$INSTDIR\resources\app.old"
    StrCpy $6 "$INSTDIR\resources\app"
    Call RenameRetry
  clean:
  RMDir /r "$INSTDIR\resources\app.new"
  ; Папка вывода могла остаться electron.new или app.new — её RMDir /r не удалит.
  SetOutPath "$INSTDIR"
  RMDir /r "$INSTDIR\resources\app.new"
  StrCmp $Swapping "1" 0 +2
    Call RollbackElectron
  RMDir /r "$INSTDIR\electron.new"
  StrCmp $Stopped "1" 0 done
  StrCmp $FailWhy "" 0 +2
    StrCpy $FailWhy "$(S_W_ABORT)"
  Call ReportFailed
  done:
FunctionEnd

; Старая версия запущена — спросить и остановить. Скрипт выполняет старый Kermach.exe как node: его клиент знает договор его демона.
Function StopRunning
  StrCpy $Stopped 0
  StrCpy $Swapping 0
  StrCpy $RbFail 0
  IfFileExists "$INSTDIR\Kermach.exe" 0 done
  InitPluginsDir
  File "/oname=$PLUGINSDIR\update-stop.js" "${STOPJS}"
  System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", t "1")'
  nsExec::Exec '"$INSTDIR\Kermach.exe" "$PLUGINSDIR\update-stop.js" check "$INSTDIR"'
  Pop $0
  ; 10 — работают процессы; 11 — список процессов не прочитался (t1376): «не знаю» не значит «не запущен», как 10.
  StrCmp $0 "10" busyfound
  StrCmp $0 "11" busyfound unset
  busyfound:
  StrCpy $1 "ответ: да"
  ; t1362: тихий режим (/S, так ставит winget) работающий Kermach не останавливает — winget upgrade --all оборвал бы агентов.
  ; Выход с кодом 4 (в манифесте winget — packageInUse), причина — в update.log. Остановить и обновить тихо — только с /CLOSEAPP.
  IfSilent 0 asked
  ${GetParameters} $2
  ClearErrors
  ${GetOptions} $2 "/CLOSEAPP" $3
  IfErrors 0 +6
    nsExec::Exec '"$INSTDIR\Kermach.exe" "$PLUGINSDIR\update-stop.js" busy "$INSTDIR"'
    Pop $0
    System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", p 0)'
    SetErrorLevel 4
    Quit
  StrCpy $1 "тихий режим с /CLOSEAPP: без окна, согласие по умолчанию"
  asked:
  MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "$(S_ASK)" /SD IDOK IDOK stop
  System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", p 0)'
  SetErrorLevel 2
  Quit
  stop:
  DetailPrint "$(S_STOPPING)"
  nsExec::Exec '"$INSTDIR\Kermach.exe" "$PLUGINSDIR\update-stop.js" stop "$INSTDIR" "$1"'
  Pop $0
  System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", p 0)'
  StrCmp $0 "0" stopped
    StrCpy $FailWhy "$(S_W_STOP)"
    StrCpy $FailDo "$(S_DO_STOP)"
    Call ReportFailed
    SetErrorLevel 3
    Quit
  stopped:
  StrCpy $Stopped 1
  ; t1624: до первой записи. Код 12 и 13 — ставить нельзя, ничего не тронуто. Другой код (скрипт не отработал) — ставим: ошибку записи поймает секция.
  SectionGetSize 0 $4
  ; t1651: Electron лежит дважды (electron.new и прежний рядом), места нужно вдвое больше.
  IntOp $4 $4 * 2
  System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", t "1")'
  nsExec::Exec '"$INSTDIR\Kermach.exe" "$PLUGINSDIR\update-stop.js" ready "$INSTDIR" "$4"'
  Pop $0
  System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", p 0)'
  StrCmp $0 "12" 0 +3
    StrCpy $FailWhy "$(S_W_LOCKED)"
    Goto notready
  StrCmp $0 "13" 0 done
    StrCpy $FailWhy "$(S_W_DISK)"
    StrCpy $FailDo "$(S_DO_DISK)"
  notready:
  Call ReportFailed
  SetErrorLevel 5
  Quit
  unset:
  System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", p 0)'
  done:
FunctionEnd

Section "Kermach"
  SetShellVarContext current
  ; Тексты берутся из таблицы языка только после .onInit (там $LANGUAGE ещё меняется), поэтому вывод проб — здесь.
  !if /FileExists "${SRCDIR}\probe-lang-dump.txt"
    Call DumpLang
  !endif
  Call StopRunning
  ; t1624: в тихом режиме SetOverwrite on молча пропускает занятый файл и кончает установку с кодом 0: смесь версий и новый номер в реестре.
  ; try пропускает файл и ставит флаг ошибки, его проверяем. С окном остаётся вопрос NSIS «Прервать, Повторить, Пропустить».
  ${If} ${Silent}
    SetOverwrite try
  ${EndIf}
  ; Остатки оборванной установки.
  RMDir /r "$INSTDIR\resources\app.new"
  RMDir /r "$INSTDIR\resources\app.old"
  RMDir /r "$INSTDIR\electron.new"
  RMDir /r "$INSTDIR\electron.old"
  ; Новый код — рядом со старым. Сбой здесь не трогает ничего, что работало.
  ClearErrors
  SetOutPath "$INSTDIR\resources\app.new"
  File /r /x ".codex" /x ".factory" "${SRCDIR}\*.*"
  IfErrors 0 +3
    StrCpy $FailWhy "$(S_W_NEWCODE)"
    Abort
  ; t1651: файлы Electron (Kermach.exe и остальное из app, кроме resources и ярлыка Ростислава) тоже сначала ложатся рядом, в electron.new.
  ; В папку установки они переходят переименованием, прежние уходят в electron.old. Сбой дальше (в том числе на подмене кода) —
  ; .onInstFailed возвращает и Electron, и код: остаётся целая старая версия, а не новый Electron со старым кодом (d655).
  ; Kermach.exe только что запускался из этой папки, система отпускает его не сразу (t1624) — RenameRetry повторяет до 10 с.
  ClearErrors
  SetOutPath "$INSTDIR\electron.new"
  File /r /x "resources" /x "*.lnk" "${APPDIR}\*.*"
  IfErrors 0 +3
    StrCpy $FailWhy "$(S_W_NEWFILES)"
    Abort
  CreateDirectory "$INSTDIR\electron.old"
  StrCpy $Swapping 1
  Call SwapElectron
  StrCmp $7 "0" electronswapped
    Abort
  electronswapped:
  ; Код прежней версии заменяется целиком: файл, которого в новой версии нет (старый плагин), иначе грузился бы и дальше. Данных здесь нет.
  IfFileExists "$INSTDIR\resources\app\*.*" 0 noold
    StrCpy $5 "$INSTDIR\resources\app"
    StrCpy $6 "$INSTDIR\resources\app.old"
    Call RenameRetry
    StrCmp $7 "0" noold
    StrCpy $FailWhy "$(S_W_SWAPCODE)"
    Abort
  noold:
  StrCpy $5 "$INSTDIR\resources\app.new"
  StrCpy $6 "$INSTDIR\resources\app"
  Call RenameRetry
  StrCmp $7 "0" swapped
    StrCpy $FailWhy "$(S_W_NEWDIR)"
    Abort
  swapped:
  RMDir /r "$INSTDIR\resources\app.old"
  ; Текущая папка вывода — electron.new: пока она текущая, RMDir /r её не удалит.
  SetOutPath "$INSTDIR"
  RMDir /r "$INSTDIR\electron.old"
  RMDir /r "$INSTDIR\electron.new"
  ; [kermach-next] Files of earlier builds that this one does not ship (make-setup.js GONE). Here the new version is in place whole.
  !include "${GONELIST}"
  SetOverwrite on
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall Kermach.exe"

  CreateShortCut "$DESKTOP\${DISPLAY}.lnk" "$INSTDIR\Kermach.exe"
  CreateShortCut "$SMPROGRAMS\${DISPLAY}.lnk" "$INSTDIR\Kermach.exe"
  WinShell::SetLnkAUMI "$SMPROGRAMS\${DISPLAY}.lnk" "${AUMID}"

  WriteRegStr HKCU "${UNKEY}" "DisplayName" "${DISPLAY}"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "Kermach"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\Kermach.exe,0"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\Uninstall Kermach.exe"'
  WriteRegStr HKCU "${UNKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall Kermach.exe" /S'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" "$0"
  ; Обновление остановило работавшую программу — запускаем новую. Без /S это делает страница «Готово» (галочка «Запустить»).
  ${If} $Stopped == 1
    System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", t "1")'
    nsExec::Exec '"$INSTDIR\Kermach.exe" "$PLUGINSDIR\update-stop.js" note "$INSTDIR" "установлена версия ${VERSION}"'
    Pop $0
    System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", p 0)'
  ${EndIf}
  ${If} $Stopped == 1
  ${AndIf} ${Silent}
    Exec '"$INSTDIR\Kermach.exe"'
  ${EndIf}
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  ; Запущенный Kermach (окно или демон) держит Kermach.exe: удалить его не выйдет — останавливаемся до того, как что-то тронули.
  ClearErrors
  Delete "$INSTDIR\Kermach.exe"
  IfErrors 0 +3
    MessageBox MB_OK|MB_ICONSTOP "$(S_UN_RUNNING)" /SD IDOK
    Abort
  Delete "$DESKTOP\${DISPLAY}.lnk"
  Delete "$SMPROGRAMS\${DISPLAY}.lnk"
  DeleteRegKey HKCU "${UNKEY}"
  ; Только свои файлы по списку сборки (человек мог выбрать общую папку — RMDir /r по ней стёр бы чужое).
  ; Папка данных %APPDATA%\TERMINALUS остаётся.
  !include "${FILELIST}"
  Delete "$INSTDIR\update-failed.log"
  Delete "$INSTDIR\Uninstall Kermach.exe"
  RMDir "$INSTDIR"
SectionEnd
