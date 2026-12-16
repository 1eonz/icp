@echo off
::进入D盘
d:
::进入nginx目录    这里是自己的nginx目录
cd D:\workStore\ump-demo1211
chcp 65001
color 0e
:menu
ECHO.
ECHO. * * * * * * * * * Nginx管理程序 * * * * * * * * *
ECHO. *                                               *
ECHO. *                 1 启动Nginx                   *
ECHO. *                                               *
ECHO. *                 2 关闭Nginx                   *
ECHO. *                                               *
ECHO. *                 3 重启Nginx                   *
ECHO. *                                               *
ECHO. *                 4 查看版本                    *
ECHO. *                                               *
ECHO. *                 5 检查配置                    *
ECHO. *                                               *
ECHO. *                 6 退 出 BAT                   *
ECHO. *                                               *
ECHO. * * * * * * * * * * * * * * * * * * * * * * * * *
ECHO.
ECHO.请输入选择项目的序号：
set /p ID=
IF "%id%"=="1" GOTO cmd1
IF "%id%"=="2" GOTO cmd2
IF "%id%"=="3" GOTO cmd3
IF "%id%"=="4" GOTO cmd4
IF "%id%"=="5" GOTO cmd5
IF "%id%"=="6" EXIT
PAUSE
:cmd1
start nginx
ECHO. 已开启
GOTO menu
:cmd2
nginx -s stop
ECHO. 已关闭
GOTO menu
:cmd3
nginx -s stop
ECHO. 已关闭
start nginx
ECHO. 已开启
GOTO menu
:cmd4
ECHO. 版本如下
nginx -v
GOTO menu
:cmd5
ECHO. 检查nginx.conf文件
nginx -t
GOTO menu

