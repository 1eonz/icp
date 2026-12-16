set -x
rm -rvf ICPSDK_ALL.js
rm -rvf JS_DEV.ZIP
rm -rvf worker.js

mv ICPSDK_Worker.js ICPSDK_Worker.TEMP
mv ICPSDK_UMP.js ICPSDK_UMP.TEMP

cat *.js > ICPSDK_ALL.TEMP
cat NoPlugin/*.js > ICPSDK_ALL.TEMP

mv ICPSDK_ALL.TEMP ICPSDK_ALL.js
mv ICPSDK_Worker.TEMP ICPSDK_Worker.js
mv ICPSDK_UMP.TEMP ICPSDK_UMP.js

ProjectPath=$1
curdate=$(date '+%Y-%m-%d')
echo ${curdate}

#versionpath=$2
#packagepath='\\10.148.193.91\Install\EAPP\Daily\${curdate}\'${versionpath//\//\\}
#mkdir ${packagepath}

cp -rvf "${ProjectPath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_SDK/ICPSDK_ALL.js" "${ProjectPath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_DEV/src/js/huaweiSDK"
cp -rvf "${ProjectPath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_SDK/NoPlugin/." "${ProjectPath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_DEV/src/js"
bash ./build_ump.sh "${ProjectPath}"

#cd "${ProjectPath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_DEV"
#zip a -r JS_DEV.zip ./*
#cp -rvf "JS_DEV.zip" ${packagepath}
#rm -vf "${packagepath}/WN_JSSDK_CODE_VOB/Source/eSDK_JS/JS_DEV/JS_DEV.zip


