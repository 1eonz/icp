#!/bin/bash
ARCH=$(uname -m)
CUR_PATH=/opt/MSP_SDK
LD_PARAMS=`echo $LD_LIBRARY_PATH |grep ${CUR_PATH}`

cd $CUR_PATH
export LD_LIBRARY_PATH=$CUR_PATH/lib:$LD_LIBRARY_PATH


if [ -d "lib/alsa" ]; then
    zip -ry alsa.zip lib/alsa
    rm -rf lib/alsa
fi

if [ ! -f "libmpv.zip" ] && lscpu | grep -i "Model name" | grep -q "kirin990"; then
    zip -ry libmpv.zip lib/libmpv*
    rm -rf lib/libmpv*
    cp -r /lib/aarch64-linux-gnu/libmpv.so* lib
    if [ ! -f "lib/libmpv.so" ]; then
        cd lib
        files=(libmpv.so*)
        first_file="${files[0]}"
        ln -s ${first_file} libmpv.so
        cd $CUR_PATH
    fi
fi

if [ "$ARCH" = "x86_64" ]; then
    export ALSA_CONFIG_PATH=/usr/share/alsa/alsa.conf
    export ALSA_PLUGIN_DIR=/usr/lib/x86_64-linux-gnu/alsa-lib
elif [ "$ARCH" = "aarch64" ]; then
    export ALSA_CONFIG_PATH=/usr/share/alsa/alsa.conf
    export ALSA_PLUGIN_DIR=/usr/lib/aarch64-linux-gnu/alsa-lib
fi

echo $LD_LIBRARY_PATH
echo $ALSA_CONFIG_PATH
echo $ALSA_PLUGIN_DIR

cd $CUR_PATH
$CUR_PATH/stop.sh
nohup $CUR_PATH/MSP_S 2>&1 &
sleep 1

GET_MSP_PID=`ps -ef |grep MSP_S |grep -v grep |awk 'END{print $2}'`
if [ "$GET_MSP_PID" != "" ]; then                                                                                                                                                                                             
	echo "MSP_S is runnig, PID=$GET_MSP_PID."	
else
	echo "MSP_S is stoped."
fi

