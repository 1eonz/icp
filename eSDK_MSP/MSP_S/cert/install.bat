::@echo off 
setlocal enabledelayedexpansion 
cd /d %~dp0
echo %cd% >> install.log

set fileName=%1%

echo get Administrator
cacls.exe "%SystemDrive%\System Volume Information" >nul 2>nul
if %errorlevel%==0 goto Admin
if exist "%temp%\getadmin.vbs" del /f /q "%temp%\getadmin.vbs"
echo Set RequestUAC = CreateObject^("Shell.Application"^)>"%temp%\getadmin.vbs"
echo RequestUAC.ShellExecute "%~s0","%fileName%","","runas",1 >>"%temp%\getadmin.vbs"
echo WScript.Quit >>"%temp%\getadmin.vbs"
"%temp%\getadmin.vbs" /f
if exist "%temp%\getadmin.vbs" del /f /q "%temp%\getadmin.vbs"
exit

:Admin
echo get Administrator successfully >> install.log
 

certutil -addstore -enterprise -f -v root  "Huawei_IT_Product_CA.cer"
if %errorlevel% equ 0 (
	echo "install "Huawei_IT_Product_CA.cer" success" >> install.log
) else (
	echo "install "Huawei_IT_Product_CA.cer" failed" >> install.log
)
certutil -addstore -f "TRUSTEDPEOPLE" "Huawei_IT_Product_CA.cer"
if %errorlevel% equ 0 (
	echo "install "Huawei_IT_Product_CA.cer", set trustedpeople success" >> install.log
) else (
	echo "install "Huawei_IT_Product_CA.cer", set trustedpeople failed" >> install.log
)



certutil -addstore -enterprise -f -v root  "Huawei_Equipment_Root_CA.der"
if %errorlevel% equ 0 (
	echo "install "Huawei_Equipment_Root_CA.der" success" >> install.log
) else (
	echo "install "Huawei_Equipment_Root_CA.der" failed" >> install.log
)
certutil -addstore -f "TRUSTEDPEOPLE" "Huawei_Equipment_Root_CA.der"
if %errorlevel% equ 0 (
	echo "install "Huawei_Equipment_Root_CA.der", set trustedpeople success" >> install.log
) else (
	echo "install "Huawei_Equipment_Root_CA.der", set trustedpeople failed" >> install.log
)



certutil -addstore -enterprise -f -v root  "server.pem"
if %errorlevel% equ 0 (
	echo "install "server.pem" success" >> install.log
) else (
	echo "install "server.pem" failed" >> install.log
)
certutil -addstore -f "TRUSTEDPEOPLE" "server.pem"
if %errorlevel% equ 0 (
	echo "install "server.pem", set trustedpeople success" >> install.log
) else (
	echo "install "server.pem", set trustedpeople failed" >> install.log
)



certutil -addstore -enterprise -f -v root  "certPWI.pem"
if %errorlevel% equ 0 (
	echo "install "certPWI.pem" success" >> install.log
) else (
	echo "install "certPWI.pem" failed" >> install.log
)
certutil -addstore -f "TRUSTEDPEOPLE" "certPWI.pem"
if %errorlevel% equ 0 (
	echo "install "certPWI.pem", set trustedpeople success" >> install.log
) else (
	echo "install "certPWI.pem", set trustedpeople failed" >> install.log
)
echo "over"
@exit

