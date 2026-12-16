rm -rf worker.js
rm -rf Interface_ICPSDK_ALL.js

mv ICPSDK_ALL.js ICPSDK_ALL.TEMP
mv ICPSDK.js ICPSDK.TEMP

cat JSSDK_interface/*.js > Interface_ICPSDK_ALL.TEMP
cat NoPlugin/*.js >> Interface_ICPSDK_ALL.TEMP
cat ICPSDK_Common.js >> Interface_ICPSDK_ALL.TEMP
cat *.js > worker.TEMP

mv Interface_ICPSDK_ALL.TEMP Interface_ICPSDK_ALL.js
mv worker.TEMP worker.js
mv ICPSDK_ALL.TEMP ICPSDK_ALL.js
mv ICPSDK.TEMP ICPSDK.js

ProjectPath=$1
[ -d "${ProjectPath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_DEV/ump" ] && rm -rf "${ProjectPath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_DEV/ump"


cp -rvf "${ProjectPath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_SDK/worker.js" "${ProjectPath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_DEV/Multi-Window/html/js/huaweiSDK"
cp -rvf "${ProjectPath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_SDK/Interface_ICPSDK_ALL.js" "${ProjectPath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_DEV/Multi-Window/html/js/huaweiSDK/ICPSDK_ALL.js"
cp -rvf "${ProjectPath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_SDK/NoPlugin/install/amrnb.min.js" "${ProjectPath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_DEV/Multi-Window/html/js"
cp -rvf "${ProjectPath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_SDK/NoPlugin/install/msp-plugin.js" "${ProjectPath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_DEV/Multi-Window/html/js"
cp -rvf "${ProjectPath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_SDK/NoPlugin/install/worker" "${ProjectPath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_DEV/Multi-Window/html/js"
cp -rvf "${ProjectPath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_UMP_SDK/ump-demo/html" "${ProjectPath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_DEV/ump"
cp -rvf "${ProjectPath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_SDK/ICPSDK_ALL.js" "${ProjectPath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_DEV/ump/js/huaweiSDK"
