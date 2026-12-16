#!/bin/bash
CUR_PATH=$2
CURTIME=`date +"%Y-%m-%d %H:%M:%S"`

echo "[${CURTIME}][modifyMdcIp.sh] start execute."
echo "[${CURTIME}][modifyMdcIp.sh] current directory=$2"

sed -i '/localhost.cloudicp.huawei.com/d' /etc/hosts
sed -i '/sdkserver.cloudicp.huawei.com/d' /etc/hosts
echo "127.0.0.1 localhost.cloudicp.huawei.com" >> /etc/hosts
echo "$1 sdkserver.cloudicp.huawei.com" >> /etc/hosts

GET_HOSTS=`cat /etc/hosts |grep "sdkserver.cloudicp.huawei.com"`

if [  "$GET_HOSTS" == "" ]; then
	echo "[${CURTIME}][modifyMdcIp.sh] modify MdcIp failure !" 
	exit 1;
fi

echo "[${CURTIME}][modifyMdcIp.sh] modify MdcIp success !"
exit 0
