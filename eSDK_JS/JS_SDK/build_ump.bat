del Interface_ICPSDK_ALL.js
del worker.js

ren ICPSDK_ALL.js ICPSDK_ALL.TEMP
ren ICPSDK.js ICPSDK.TEMP

type JSSDK_interface\*.js > Interface_ICPSDK_ALL.TEMP
type NoPlugin\*.js >> Interface_ICPSDK_ALL.TEMP
type ICPSDK_Common.js >> Interface_ICPSDK_ALL.TEMP
type *.js > worker.TEMP

ren Interface_ICPSDK_ALL.TEMP Interface_ICPSDK_ALL.js
ren worker.TEMP worker.js
ren ICPSDK_ALL.TEMP ICPSDK_ALL.js
ren ICPSDK.TEMP ICPSDK.js

if not exist %ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_DEV\ump (
    echo The %ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_DEV\ump is not exist, create now...
    md %ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_DEV\ump
) else (
    echo The %ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_DEV\ump is exist!	
    del /q /s %ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_DEV\ump
    rmdir /s /q %ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_DEV\ump
    md %ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_DEV\ump
)

xcopy /y /i /r /s "%ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_SDK\worker.js" "%ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_DEV\Multi-Window\html\js\huaweiSDK"
copy /Y "%ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_SDK\Interface_ICPSDK_ALL.js" "%ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_DEV\Multi-Window\html\js\huaweiSDK\ICPSDK_ALL.js"
xcopy /Y /E "%ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_SDK\NoPlugin\install" "%ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_DEV\Multi-Window\html\js\"
xcopy /Y /E "%ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_UMP_SDK\ump-demo\html" "%ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_DEV\ump\"
copy /Y "%ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_SDK\Interface_ICPSDK_ALL.js" "%ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_DEV\ump\js\huaweiSDK\ICPSDK_ALL.js"
xcopy /Y /E "%ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_SDK\NoPlugin\install" "%ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_DEV\ump\js\"
xcopy /y /i /r /s "%ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_SDK\worker.js" "%ProjectPath%\WN_JSSDK_CODE_VOB\Source\eSDK_JS\JS_DEV\ump\js\huaweiSDK\"
