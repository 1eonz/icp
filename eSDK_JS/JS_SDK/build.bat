@echo off
chcp 65001 >nul
del ICPSDK_ALL.js
del JS_DEV.ZIP
del worker.js

ren ICPSDK_Worker.js ICPSDK_Worker.TEMP
ren ICPSDK_UMP.js ICPSDK_UMP.TEMP

type *.js > ICPSDK_ALL.TEMP
type NoPlugin\*.js >> ICPSDK_ALL.TEMP

ren ICPSDK_ALL.temp ICPSDK_ALL.js
ren ICPSDK_Worker.TEMP ICPSDK_Worker.js
ren ICPSDK_UMP.TEMP ICPSDK_UMP.js

:: 判断 %1 是否为空
if "%~1"=="" (
    set "ProjectPath=%~dp0..\..\..\..\"
) else (
    set "ProjectPath=%~1"
)
set "ProjectPath=%ProjectPath:/=\%"
set	WinRarRoot=C:\Program Files\WinRAR

set versionpath=%2
for /f %%i in ('powershell -NoProfile -Command "Get-Date -Format yyyy-MM-dd"') do set "curdate=%%i"
echo %curdate%
curl -s -o global_user_domain.json http://safeconf.rd.td-tech.com/CI-manifest/ICP-D/global_user_domain.json
for /f "usebackq delims=" %%i in (`python -c "import sys, json; print(json.load(open('global_user_domain.json'))['VERSION_PACKAGE']['ICP-D']['eAPP']['GiteeREPO'])"`) do set GiteeREPO=%%i
for /f "usebackq delims=" %%i in (`python -c "import sys, json; print(json.load(open('global_user_domain.json'))['VERSION_PACKAGE']['ICP-D']['eAPP']['GiteeAPIToken'])"`) do set GiteeAPIToken=%%i
set VERSION_PATH=JSSDK/%curdate%/%versionpath%/%SDK_BRANCH%

md %ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_DEV\src\js
xcopy /y /i /r "%ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_SDK\ICPSDK_ALL.js" "%ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_DEV\src\js\huaweiSDK\"
xcopy /Y /E "%ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_SDK\NoPlugin\install" "%ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_DEV\src\js\"

call build_ump.bat

cd "%ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_DEV"
rd /s /q "%ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_DEV\src"
"%WinRarRoot%\WinRAR.exe" a -r JS_DEV.zip .\*
curl --fail --header "Authorization: Bearer %GiteeAPIToken%" -T "JS_DEV.zip" "%GiteeREPO%/%VERSION_PATH%/" || { echo "upload JS_DEV.zip failed"; exit 1; }

cd /d "%~dp0"
del ICPSDK_ALL.js
del worker.js
del Interface_ICPSDK_ALL.js
