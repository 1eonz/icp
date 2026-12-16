// src.cpp: 定义应用程序的入口点。

#include <iostream>
#include <boost/thread/thread.hpp>

//#include <tchar.h>    //aaron_arm
//#include <QTextCodec>
//#include <QApplication>

#include "common/log/logsrv.h"
#include "WsManager.h"
#include "StringUtil.h"
#include "AppContext.h"
#include "msp_service_s.h"
#include "msp_service_media.h"
#include "websocket/iListener.h"
#include "websocket/SslListener.h"
#include "websocket/NormalListener.h"
#include "mediasdk/include/lpconfig.h"
using namespace std;

#define SERVICE_NAME ("MSP_S.exe")

char *g_pMspVersion = nullptr;
const std::string configIniFileName = ".//MSP_Config.ini";

string g_ssl_cert_filepath;
string g_ssl_private_key_filepath;
int g_language = 1;
extern LPCTSTR szAppName;
extern severity_level logLevel;
extern void MspExit();

// QApplication* g_QtApp;
bool g_wssflow_ssl_enable = false;
bool g_follow_enable = false;
bool g_switch_enable = true;



//这里因为SDL组件 #define main SDL_main，所以会找不到main函数
#undef main
int main(int argc, char **argv)
{
	//初始化配置信息，读取所有配置文件内容
    init_cfg();
    try {
        int logLevelInt = lp_config_get_int(get_cfg(MSPCONFINI), "LOG", "log_level", 0);
        if (logLevelInt <= 4 && logLevelInt >= 0) {
            logLevel = (severity_level) logLevelInt;
        }
    } catch (...) {
        std::cout << "Error Occurs When Read Config Ini";
    }
	try {
        const char* pIniString = nullptr;
        g_pMspVersion = new char[128];
        memset(g_pMspVersion, 0, 128 * sizeof(char));
		pIniString = lp_config_get_string(get_cfg(MSPCONFINI), "VERSION", "version", "000.000.001");
        strncpy(g_pMspVersion, pIniString, 128);
	}
	catch (...) {
		MSP_LOG_ERROR << "Read Config RingVolume ringVolume Error";
	}

	LogInit();
	AppContext_T.Init();
    AddLogModule("native", "./log");
    AddLogModule("client", "./log");
    MSP_LOG_INFO << "MSP Version: " << std::string(g_pMspVersion);
	MSP_LOG_INFO << "MSP_S build time: " << __DATE__ << " " << __TIME__;

    WsManager::getInstance()->setWssflowSslFlag(g_wssflow_ssl_enable);
    try {
        g_language = lp_config_get_int(get_cfg(MSPCONFINI),"LAN", "language", 1);
    } catch (...) {
        MSP_LOG_ERROR << "Read Config Ini Language Error";
    }

    std::shared_ptr<iListener> listener = nullptr;
    std::shared_ptr<iListener> dataListener = nullptr;
    boost::asio::io_context ioc{1};
    if (AppContext_T.GetSslEnableFlag()) {
        listener = std::make_shared<SslListener>("127.0.0.1", 17802, ioc);
        WsManager::getInstance()->setSslFlag(true);
         MSP_LOG_INFO << "Wss enable ";
        dataListener = std::make_shared<SslListener>("127.0.0.1", 17803, ioc);
        WsManager::getInstance()->setSslFlag(true);
        MSP_LOG_INFO << "Wss data enable ";
    }

    if (nullptr == listener) {
        listener = std::make_shared<NormalListener>("127.0.0.1", 17802, ioc);
		WsManager::getInstance()->setSslFlag(false);
        MSP_LOG_INFO << "Ws enable ";
    }

    if (nullptr == dataListener) {
		dataListener = std::make_shared<SslListener>("127.0.0.1", 17803, ioc);
		WsManager::getInstance()->setSslFlag(false);
		MSP_LOG_INFO << "Ws data enable ";
	}

    boost::thread wsThread([&]() {
		MSP_LOG_INFO << "Start new thread msp_s";
		listener->run();
		ioc.run();
    });
    wsThread.detach();

    boost::thread wsDataThread([&]() {
		MSP_LOG_INFO << "Start new data thread";
		dataListener->run();
		ioc.run();
	});
	wsDataThread.detach();

    std::shared_ptr<iListener> listener_d = nullptr;
    boost::asio::io_context ioc_d{1};
    if (AppContext_T.GetSslEnableFlag()) {
      listener_d = std::make_shared<SslListener>("127.0.0.1", 17801, ioc_d);
      WsManager::getInstance()->setSslFlag(true);
      MSP_LOG_INFO << "msp_d Wss enable ";
    }

    if (nullptr == listener_d) {
        listener_d = std::make_shared<NormalListener>("127.0.0.1", 17801, ioc_d);
		WsManager::getInstance()->setSslFlag(false);
        MSP_LOG_INFO << "msp_d Ws enable ";
    }

    boost::thread wsThreadD([&]() {
		MSP_LOG_INFO << "Start new thread msp_d";
		listener_d->run();
		ioc_d.run();
    });
    wsThreadD.detach();


	MSP_LOG_INFO << "QApplication start";
	//QApplication a(argc, argv);
	//g_QtApp = &a;
	//a.setWindowIcon(QIcon("closePress.bmp"));
	//a.exec();

	char inputStr[1024] = { 0 };
	string exitString = "exit";
	while (true)
	{
		Sleep(100);
	}
	MSP_LOG_INFO << "MSP exit";
    MspExit();
	return 0;
}
