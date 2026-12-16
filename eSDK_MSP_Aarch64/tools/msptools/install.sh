#!/bin/bash
CUR_PATH=`pwd`
CURTIME=`date +"%Y-%m-%d %H:%M:%S"`
CURUSERNAME=`whoami`
CURUSERGROUP=`groups |grep ${CURUSERNAME} |sed 's/ .*//g'`

echo "${CUR_PATH}/modifyMdcIp.sh $1 $2"
sed -i "s/localIP=.*/localIP=$2/g" ./MSP_Config.ini
sudo -i <<EOF
chown -R ${CURUSERNAME}:${CURUSERGROUP} /etc/hosts*
"${CUR_PATH}"/modifyMdcIp.sh $1 "${CUR_PATH}" >> "${CUR_PATH}"/install.log 2>&1
chown -R ${CURUSERNAME}:${CURUSERGROUP} "${CUR_PATH}"/install.log
rm -f /lib/aarch64-linux-gnu/msp
ln -s "${CUR_PATH}"/lib /lib/aarch64-linux-gnu/msp
EOF

if [ "$?" = "0" ];then
	echo "[${CURTIME}][install.sh] install success !" >> "${CUR_PATH}"/install.log
else
	echo "[${CURTIME}][install.sh] install failure !" >> "${CUR_PATH}"/install.log
fi
exit
