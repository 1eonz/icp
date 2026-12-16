#!/bin/sh
CUR_PATH=/opt/JssdkCertsInstall
LOCAL_IP=""
MDC_IP=""
LOCAL_USER=""
CURTIME=`date +"%Y-%m-%d %H:%M:%S"`
FUNCTION_NAME="installcerts.sh"


CheckCertutil()
{
	CURTIME=`date +"%Y-%m-%d %H:%M:%S"`
	if command -v certutil >/dev/null 2>&1; then
		echo "[${CURTIME}][${FUNCTION_NAME}] certutil is exist." >> ${CUR_PATH}/install.log 2>&1	
	else
		echo "[${CURTIME}] start dpkg libnss3." >> ${CUR_PATH}/install.log 2>&1
		sudo dpkg -i ${CUR_PATH}/libnss3*
	fi
}

InstallCerts()
{
	CURTIME=`date +"%Y-%m-%d %H:%M:%S"`
	echo "[${CURTIME}][${FUNCTION_NAME}] InstallCerts now." >> ${CUR_PATH}/install.log 2>&1	
	
	
	echo "[${CURTIME}][${FUNCTION_NAME}] Install certs for system start." >> ${CUR_PATH}/install.log 2>&1
	sudo cp -f ${CUR_PATH}/eAPP610.cer /usr/local/share/ca-certificates/eAPP610.crt
	sudo cp -f ${CUR_PATH}/Huawei_Equipment_Root_CA.der /usr/local/share/ca-certificates/Huawei_Equipment_Root_CA.crt
	sudo cp -f ${CUR_PATH}/Huawei_IT_Product_CA.cer /usr/local/share/ca-certificates/Huawei_IT_Product_CA.crt	
	sudo update-ca-certificates
	sudo ls -la /etc/ssl/certs/ | egrep 'eAPP610|Huawei' >> ${CUR_PATH}/install.log 2>&1
	echo "[${CURTIME}][${FUNCTION_NAME}] Install certs for system end." >> ${CUR_PATH}/install.log 2>&1
	
	
	CURTIME=`date +"%Y-%m-%d %H:%M:%S"`
	WHOAMI=$(who|sed -n '1p'|awk '{print $1}')
	echo "[${CURTIME}][${FUNCTION_NAME}] ${WHOAMI} Install certs for brower start." >> ${CUR_PATH}/install.log 2>&1
	[ -d /home/$WHOAMI/.pki/nssdb ] || ( mkdir -p /home/$WHOAMI/.pki/nssdb && certutil -N -d sql:~/.pki/nssdb --empty-password )
	
	Cert_Object=`openssl x509 -subject -noout -in ${CUR_PATH}/eAPP610.cer`
	Cert_Info=`certutil -L -n "$Cert_Object" -d /home/$WHOAMI/.pki/nssdb`
	if [ -n "$Cert_Info" ];then
		echo "[${CURTIME}][${FUNCTION_NAME}] $Cert_Object, 证书已经安装." >> ${CUR_PATH}/install.log 2>&1
	else
		echo "[${CURTIME}][${FUNCTION_NAME}] Cert_Object_Subject=\"${Cert_Object}\", 证书开始安装." >> ${CUR_PATH}/install.log 2>&1
		Cert_Res=`certutil -A -n "$Cert_Object" -t "CT,C,c" -i ${CUR_PATH}/eAPP610.cer -d sql:/home/${WHOAMI}/.pki/nssdb`
		if [ 0 -ne $? ];then
			echo "[${CURTIME}][${FUNCTION_NAME}] $Cert_Object, 证书安装失败" >> ${CUR_PATH}/install.log 2>&1
		else
			echo "[${CURTIME}][${FUNCTION_NAME}] $Cert_Object, 证书安装成功" >> ${CUR_PATH}/install.log 2>&1
		fi
	fi
	
	Cert_Object=`openssl x509 -subject -noout -in ${CUR_PATH}/Huawei_Equipment_Root_CA.der`
	Cert_Info=`certutil -L -n "$Cert_Object" -d /home/$WHOAMI/.pki/nssdb`
	if [ -n "$Cert_Info" ];then
		echo "[${CURTIME}][${FUNCTION_NAME}] $Cert_Object, 证书已经安装." >> ${CUR_PATH}/install.log 2>&1
	else
		echo "[${CURTIME}][${FUNCTION_NAME}] Cert_Object_Subject=\"${Cert_Object}\", 证书开始安装." >> ${CUR_PATH}/install.log 2>&1
		Cert_Res=`certutil -A -n "$Cert_Object" -t "CT,C,c" -i ${CUR_PATH}/Huawei_Equipment_Root_CA.der -d sql:/home/$WHOAMI/.pki/nssdb`
		if [ 0 -ne $? ];then
			echo "[${CURTIME}][${FUNCTION_NAME}] $Cert_Object, 证书安装失败" >> ${CUR_PATH}/install.log 2>&1
		else
			echo "[${CURTIME}][${FUNCTION_NAME}] $Cert_Object, 证书安装成功" >> ${CUR_PATH}/install.log 2>&1
		fi
	fi
	
	Cert_Object=`openssl x509 -subject -noout -in ${CUR_PATH}/Huawei_IT_Product_CA.cer`
	Cert_Info=`certutil -L -n "$Cert_Object" -d /home/$WHOAMI/.pki/nssdb`
	if [ -n "$Cert_Info" ];then
		echo "[${CURTIME}][${FUNCTION_NAME}] $Cert_Object, 证书已经安装." >> ${CUR_PATH}/install.log 2>&1
	else
		echo "[${CURTIME}][${FUNCTION_NAME}] Cert_Object_Subject=\"${Cert_Object}\", 证书开始安装." >> ${CUR_PATH}/install.log 2>&1
		Cert_Res=`certutil -A -n "$Cert_Object" -t "CT,C,c" -i ${CUR_PATH}/Huawei_IT_Product_CA.cer -d sql:/home/$WHOAMI/.pki/nssdb`
		if [ 0 -ne $? ];then
			echo "[${CURTIME}][${FUNCTION_NAME}] $Cert_Object, 证书安装失败" >> ${CUR_PATH}/install.log 2>&1
		else
			echo "[${CURTIME}][${FUNCTION_NAME}] $Cert_Object, 证书安装成功" >> ${CUR_PATH}/install.log 2>&1
		fi
	fi
	
	CURTIME=`date +"%Y-%m-%d %H:%M:%S"`
	echo "[${CURTIME}][${FUNCTION_NAME}] Install certs for brower end." >> ${CUR_PATH}/install.log 2>&1
	
	
	echo "[${CURTIME}][${FUNCTION_NAME}] InstallCerts end." >> ${CUR_PATH}/install.log 2>&1
}

init()
{
	CheckCertutil
	InstallCerts
}

main()
{
	CURTIME=`date +"%Y-%m-%d %H:%M:%S"`
	echo "[${CURTIME}] install jssdk cert, start !" >> ${CUR_PATH}/install.log 
	init
	CURTIME=`date +"%Y-%m-%d %H:%M:%S"`
	echo "[${CURTIME}] install jssdk cert, over !" >> ${CUR_PATH}/install.log
}

main
