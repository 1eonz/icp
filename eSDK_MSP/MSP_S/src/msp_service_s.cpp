// src.cpp: 定义应用程序的入口点。

#include <tchar.h>
#include <iostream>
#include <boost/thread/thread.hpp>

#include <QTextCodec>
#include <QApplication>

#include <getopt.h>
#include "WsManager.h"
#include "StringUtil.h"
#include "AppContext.h"
#include "CrashDumper.h"
#include "msp_service_s.h"
#include "msp_service_media.h"
#include "websocket/iListener.h"
#include "websocket/SslListener.h"
#include "websocket/NormalListener.h"
using namespace std;

#define SERVICE_NAME ("MSP_S.exe")

const std::string configIniFileName = ".//MSP_Config.ini";

char *g_pMspVersion = nullptr;
string g_ssl_cert_filepath;
string g_ssl_private_key_filepath;
int g_language = 1;
extern LPCTSTR szAppName;
extern severity_level logLevel;
extern void MspExit();

QApplication* g_QtApp;
bool g_ssl_enable = false;
bool g_wssflow_ssl_enable = false;
bool g_follow_enable = false;
bool g_switch_enable = true;
bool g_msp_has_used = true;

static struct option options[] = {
	{ "help",	no_argument,		nullptr, 'h' },
	{ "ssl",	no_argument,		nullptr, 's' },
	{ "resource_path", required_argument,	nullptr, 'r' },
	{ "log_path", required_argument,	nullptr, 'l' },
	{ "cert_file", required_argument,	nullptr, 'c' },
	{ "key_file", required_argument,	nullptr, 'k' },
	{ "ws_port", required_argument,	nullptr, 'p' },
	{ NULL, 0, 0, 0 }
};



// 这里因为SDL组件 #define main SDL_main，所以会找不到main函数
#undef main
int main(int argc, char **argv)
{
    HANDLE m_hMutex = CreateMutex(nullptr, TRUE, TEXT("MSP_S.exe"));
    DWORD dwRet = GetLastError();
    char path[MAX_PATH] = { 0 };
    GetModuleFileName(NULL, path, MAX_PATH);
    std::string strPath(path);
    strPath = strPath.substr(0, strPath.rfind("\\") + 1);
    strPath += "data";
    MSP_LOG_INFO << "VideoWindow::slot_Snapshot strPath:" << strPath;
    QString qStrFilePath = strPath.c_str();
    QDir dir(qStrFilePath);
    if (!dir.exists())
    {
        dir.mkdir(strPath.c_str());
    }

    if (m_hMutex)
    {
        if (ERROR_ALREADY_EXISTS == dwRet)
        {
            MessageBox(nullptr, TEXT("Application is already running"), szAppName, MB_ICONERROR);
            MSP_LOG_ERROR << "there exists another msp_s, this program will be exiting ";
            CloseHandle(m_hMutex);
            return 0;
        }
    }

    try {
        int logLevelInt = StringUtil::readIntFromIniFile("LOG", "log_level", 0, configIniFileName.c_str());
        if (logLevelInt <= 4 && logLevelInt >= 0) {
            logLevel = (severity_level) logLevelInt;
        }
    } catch (...) {
        std::cout << "Error Occurs When Read Config Ini";
    }
	try {
        g_pMspVersion = new char[128];
        memset(g_pMspVersion, 0, 128 * sizeof(char));
		StringUtil::readStringFromIniFile("VERSION", "version", "000.000.001", g_pMspVersion, MAX_STR_LEN,
			configIniFileName.c_str());
	}
	catch (...) {
		MSP_LOG_INFO << "Read Config Ini MSP version Error.";
	}

	LogInit();
    AddLogModule("native", "./log");
    AddLogModule("client", "./log");
    AppContext_T.Init();

    //启动系统CPU巡检线程（进程级后台线程，配置已加载，读[control] cpu_patrol_interval_ms）
    boost::thread cpuPatrolThread(MspServiceMedia::CpuPatrolProcess);
    cpuPatrolThread.detach();

    MSP_LOG_INFO << "MSP Version: " << std::string(g_pMspVersion);
	MSP_LOG_INFO << "MSP_S build time: " << __DATE__ << " " << __TIME__;

    WsManager::getInstance()->setWssflowSslFlag(g_wssflow_ssl_enable);
    try {
        g_language = StringUtil::readIntFromIniFile("LAN", "language", 1, configIniFileName.c_str());
    } catch (...) {
        MSP_LOG_ERROR << "Read Config Ini Language Error";
    }


	int n = 0;
	int ws_port = 0;
	char* resource_path = nullptr;
	char const* log_path = "./";
	char* cert_file = nullptr;
    char *key_file = nullptr;
    char *hsr = new char[5]{"hsr:"};

    std::shared_ptr<iListener> listener = nullptr;
	std::shared_ptr<iListener> dataListener = nullptr;
    boost::asio::io_context ioc{1};

    while (n >= 0) {
        n = getopt_long(argc, argv, hsr, options, nullptr);
        if (n < 0)
            continue;
        switch (n) {
            case 's':
                listener = std::make_shared<SslListener>("127.0.0.1", 17802, ioc);
				WsManager::getInstance()->setSslFlag(true);
                MSP_LOG_INFO << "Wss enable ";
				dataListener = std::make_shared<SslListener>("127.0.0.1", 17803, ioc);
				WsManager::getInstance()->setSslFlag(true);
				MSP_LOG_INFO << "Wss data enable ";
                break;

            case 'r':
                resource_path = optarg;
                std::cout << "Setting resource path to " << optarg << endl;
                break;

            case 'l':
                log_path = optarg;
                std::cout << "Setting log path to " << optarg << endl;
                break;

            case 'c':
                cert_file = optarg;
                g_ssl_cert_filepath = optarg;
                std::cout << "Setting cert file to " << optarg << endl;
                break;

            case 'k':
                key_file = optarg;
                g_ssl_private_key_filepath = optarg;
                std::cout << "Setting key file to " << optarg << endl;
                break;

            case 'p':
                ws_port = atoi(optarg);
                std::cout << "Setting ws port to " << optarg << endl;
                break;

            case 'h':
                std::cout << "Usage: tup_service_daemon [--ssl] [--resource_path <path>]" << endl;
                return 1;
            default:
                break;
        }
    }

    if (nullptr == listener) {
        //listener = std::make_shared<SslListener>("127.0.0.1", 17802, ioc);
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
		MSP_LOG_INFO << "Start new thread";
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

	MSP_LOG_INFO << "QApplication start";
	QApplication a(argc, argv);
	g_QtApp = &a;
	a.setWindowIcon(QIcon("closePress.bmp"));
	a.exec();

	char inputStr[1024] = { 0 };
	string exitString = "exit";
	while (cin.getline(inputStr, 1024))
	{
		if (exitString == inputStr)
		{
			break;
		}
	}
	MSP_LOG_INFO << "MSP exit";
    MspExit();
	return 0;
}
