#include "MspDStdafx.h"
#include "wsService_d.h"

#define WIN32_LEAN_AND_MEAN

#include <Windows.h>
#include "resource.h"
#include "StringUtil.h"

#include "websocket/iListener.h"
#include "websocket/NormalListener.h"
#include "websocket/SslListener.h"
#include "util/CertUtil.hpp"
#include <thread>
#include "ui/BorderlessWindow.h"


#include <shellapi.h>
#include <CrashDumper.h>
#include <atomic>
#include "WsManager.h"

#pragma   comment(lib, "shell32.lib")

char *g_pMspVersion = nullptr;
HMENU hmenu;//菜单句柄
const std::string configIniFileName = ".//MSP_Config.ini";
extern wchar_t *classNamePtr;
extern severity_level logLevel;

std::string MSP_D_TAG_NAME = "MSP_D";

bool isCertExpired = false;

void ProcessCmdLine(const char *cmdline);

extern bool g_ssl_enable;
extern int g_service_port;
extern std::string g_ssl_cert_filepath;
extern std::string g_ssl_private_key_filepath;

std::atomic_int CONNECTION_NUM;
std::atomic_bool MSP_RUN_FLAG;

HWND hwnd;

LRESULT CALLBACK WndProc(HWND hwnd, UINT message, WPARAM wParam, LPARAM lParam) {
    static NOTIFYICONDATA nid;
    UINT WM_TASKBARCREATED;
    POINT pt;//用于接收鼠标坐标
    int xx;//用于接收菜单选项返回值
    int iRet = 0;

    // 不要修改TaskbarCreated，这是系统任务栏自定义的消息
    WM_TASKBARCREATED = RegisterWindowMessage(TEXT("TaskbarCreated"));
    switch (message) {
        case WM_CREATE://窗口创建时候的消息.
            nid.cbSize = sizeof(nid);
            nid.hWnd = hwnd;
            nid.uID = 0;
            nid.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP;
            nid.uCallbackMessage = WM_USER;
            nid.hIcon = LoadIcon(GetModuleHandle(nullptr), MAKEINTRESOURCE(IDI_ICON3));
            lstrcpy(nid.szTip, (LPCSTR)g_pMspVersion);
            Shell_NotifyIcon(NIM_ADD, &nid);
            hmenu = CreatePopupMenu();//生成菜单
            //AppendMenu(hmenu,MF_STRING,IDR_PAUSE,TEXT("暂停服务"));//为菜单添加两个选项
            //AppendMenu(hmenu,MF_STRING,IDR_START,TEXT("恢复服务"));
            AppendMenu(hmenu, MF_STRING, IDR_CLOSE, TEXT("停止服务"));
            break;
        case WM_USER://连续使用该程序时候的消息.
            //if (lParam == WM_LBUTTONDOWN)
            //    MessageBox(hwnd, TEXT("Win32 API 实现系统托盘程序,双击托盘可以退出!"), (LPCSTR)g_pMspVersion, MB_OK);
            //if (lParam == WM_LBUTTONDBLCLK)//双击托盘的消息,退出.
            //    SendMessage(hwnd, WM_CLOSE, wParam, lParam);
            if (lParam == WM_RBUTTONDOWN) {
                GetCursorPos(&pt);//取鼠标坐标
                ::SetForegroundWindow(hwnd);//解决在菜单外单击左键菜单不消失的问题
                EnableMenuItem(hmenu, IDR_PAUSE, MF_GRAYED);//让菜单中的某一项变灰
                xx = TrackPopupMenu(hmenu, TPM_RETURNCMD, pt.x, pt.y, NULL, hwnd, nullptr);//显示菜单并获取选项ID
                //if (xx == IDR_PAUSE) MessageBox(hwnd, TEXT("111"), (LPCSTR)g_pMspVersion, MB_OK);
                //if (xx == IDR_START) MessageBox(hwnd, TEXT("222"), (LPCSTR)g_pMspVersion, MB_OK);
                if (xx == IDR_CLOSE) {
                    SendMessage(hwnd, WM_CLOSE, wParam, lParam);
                }
                if (xx == 0)
                    PostMessage(hwnd, WM_LBUTTONDOWN, NULL, NULL);
                //MessageBox(hwnd, TEXT("右键"), (LPCSTR)g_pMspVersion, MB_OK);
            }
            break;
        case WM_DESTROY://窗口销毁时候的消息.
            Shell_NotifyIcon(NIM_DELETE, &nid);
            PostQuitMessage(0);
            MSP_RUN_FLAG.store(false);
            Sleep(200);
            WsManager::getInstance()->closeAllMsps();
            //iRet = WinExec("taskkill /F /IM MSP_S.exe", SW_HIDE);
            LOG_INF << "WM_DESTROY kill MSP_S.exe, return:" << iRet;
            UnregisterClassW(classNamePtr, nullptr);
            delete classNamePtr;
            classNamePtr = nullptr;
            iRet = WinExec("taskkill /F /IM MSP_D.exe", SW_HIDE);
			iRet = WsManager::getInstance()->closeAllMsps();
			if (iRet == -1)
			{
				iRet = WinExec("taskkill /F /IM MSP_S.exe", SW_HIDE);
			}
            LOG_INF << "WM_DESTROY kill MSP_D.exe, return:" << iRet;
            break;
        case UM_CHECK_CONNECTION: {
            int connections = CONNECTION_NUM.load();
            if (connections <= 0 ) {
                LOG_INF << "websocket disconnect kill MSP_S.exe, return:" << iRet;
                nid.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP;
                nid.hIcon = LoadIcon(GetModuleHandle(nullptr), MAKEINTRESOURCE(IDI_ICON3));
                Shell_NotifyIcon(NIM_MODIFY, &nid);
            } else if ( connections > 0) {
                nid.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP;
                nid.hIcon = LoadIcon(GetModuleHandle(nullptr), MAKEINTRESOURCE(IDI_ICON1));
                Shell_NotifyIcon(NIM_MODIFY, &nid);
            }
            break;
        }

        default:
            /*
            * 防止当Explorer.exe 崩溃以后，程序在系统系统托盘中的图标就消失
            *
            * 原理：Explorer.exe 重新载入后会重建系统任务栏。当系统任务栏建立的时候会向系统内所有
            * 注册接收TaskbarCreated 消息的顶级窗口发送一条消息，我们只需要捕捉这个消息，并重建系
            * 统托盘的图标即可。
            */
            if (message == WM_TASKBARCREATED)
                SendMessage(hwnd, WM_CREATE, wParam, lParam);
            break;
    }
    return DefWindowProc(hwnd, message, wParam, lParam);
}

void InitHostsConfig()
{
    LOG_INF << "InitHostsConfig() entry";
	HANDLE hFlle;
	FILE file;
	char buffer[1024];
	bool sdkserverFlag = false;
	bool localhostFlag = false;
	std::string hostFileName = "C:\\Windows\\System32\\drivers\\etc\\hosts";
	std::string hostFileNamebak = "C:\\Windows\\System32\\drivers\\etc\\hosts.td.bak";
	std::string hostFileNameTemp = "C:\\Windows\\System32\\drivers\\etc\\hosts.temp";
	std::string strSdkServer = "127.0.0.1 sdkserver.cloudicp.huawei.com\n";
	std::string strLocalHost = "127.0.0.1 localhost.cloudicp.huawei.com\n";
	FILE* fnew, * fbak, * ftemp;
	try {
		if (NULL == fopen(hostFileNamebak.c_str(), "r")) {//不存在备份文件,先备份
			if (NULL == (fbak = fopen(hostFileNamebak.c_str(), "w")))
			{
				LOG_ERR << "create file:" << hostFileNamebak.c_str() << " failed.";
				return;
			}
			if (NULL == (fnew = fopen(hostFileName.c_str(), "r")))
			{
				LOG_ERR << "open file:" << hostFileName.c_str() << " failed.";
				return;
			}
			while (NULL != fgets(buffer, sizeof(buffer), fnew))
			{
				fwrite(buffer, sizeof(char), strlen(buffer), fbak);
			}
			fclose(fnew);
			fclose(fbak);
		}
		//读取源文件到临时文件
		if (NULL == (ftemp = fopen(hostFileNameTemp.c_str(), "w")))
		{
			LOG_ERR << "create file:" << hostFileNameTemp.c_str() << " failed.";
			return;
		}
		if (NULL == (fnew = fopen(hostFileName.c_str(), "r")))
		{
			LOG_ERR << "open file:" << hostFileName.c_str() << " failed.";
			return;
		}
		while (NULL != fgets(buffer, sizeof(buffer), fnew))
		{
			if (NULL != strstr(buffer, "localhost.cloudicp.huawei.com")) {//
				localhostFlag = true;
			}
			if (NULL != strstr(buffer, "sdkserver.cloudicp.huawei.com")) {//
				sdkserverFlag = true;
			}
			fwrite(buffer, sizeof(char), strlen(buffer), ftemp);
		}
		fwrite("\n", sizeof(char), strlen("\n"), ftemp);
		fclose(fnew);
		fclose(ftemp);
		if ((true == localhostFlag) && (true == sdkserverFlag)) {
            LOG_INF << "hosts file has inited.";
			return;
		}
		//将改动部分更新到源文件中
		if (NULL == (fnew = fopen(hostFileName.c_str(), "w")))
		{
			LOG_ERR << "create file:" << hostFileName.c_str() << " failed.";
            MessageBox(nullptr, TEXT("请检查hosts文件属性是否为只读或当前用户无administrator权限"), (LPCSTR)g_pMspVersion, MB_ICONERROR);
			return;
		}
		if (NULL == (ftemp = fopen(hostFileNameTemp.c_str(), "r")))
		{
			LOG_ERR << "open file:" << hostFileNameTemp.c_str() << " failed.";
			return;
		}
		while (NULL != fgets(buffer, sizeof(buffer), ftemp))
		{
			if (NULL != strstr(buffer, "localhost.cloudicp.huawei.com")) {//
				localhostFlag = true;
			}
			if (NULL != strstr(buffer, "sdkserver.cloudicp.huawei.com")) {//
				sdkserverFlag = true;
			}
			fwrite(buffer, sizeof(char), strlen(buffer), fnew);
		}
        size_t  iWriteCount = 0;
		if (false == localhostFlag) {
            iWriteCount = fwrite(strLocalHost.c_str(), sizeof(char), strLocalHost.length(), fnew);
            if (iWriteCount != strLocalHost.length()) {
                LOG_ERR << "write localhost.cloudicp.huawei.com failure";
            }
		}
		if (false == sdkserverFlag) {
            iWriteCount = fwrite(strSdkServer.c_str(), sizeof(char), strSdkServer.length(), fnew);
            if (iWriteCount != strSdkServer.length()) {
                LOG_ERR << "write sdkserver.cloudicp.huawei.com";
            }
		}
		fclose(fnew);
		fclose(ftemp);
	}
	catch (...) {
		LOG_ERR << "InitHostsConfig get exception";
	}
    LOG_INF << "InitHostsConfig() exit";;
}

//刷新任务栏图标
void RefreshTaskbarIcon()
{
    //任务栏窗口
    HWND hShellTrayWnd = ::FindWindow("Shell_TrayWnd", NULL);
    //任务栏右边托盘图标+时间区
    HWND hTrayNotifyWnd = ::FindWindowEx(hShellTrayWnd, 0, "TrayNotifyWnd", NULL);
    //不同系统可能有可能没有这层
    HWND hSysPager = ::FindWindowEx(hTrayNotifyWnd, 0, "SysPager", NULL);
    //托盘图标窗口
    HWND hToolbarWindow32;
    if (hSysPager) {
        hToolbarWindow32 = ::FindWindowEx(hSysPager, 0, "ToolbarWindow32", NULL);
    }
    else {
        hToolbarWindow32 = ::FindWindowEx(hTrayNotifyWnd, 0, "ToolbarWindow32", NULL);
    }
    if (hToolbarWindow32) {
        RECT r;
        ::GetWindowRect(hToolbarWindow32, &r);
        int width = r.right - r.left;
        int height = r.bottom - r.top;
        //从任务栏中间从左到右 MOUSEMOVE一遍，所有图标状态会被更新
        for (int x = 1; x < width; x++) {
            ::SendMessage(hToolbarWindow32, WM_MOUSEMOVE, 0, MAKELPARAM(x, height / 2));
        }
    }
}

int WINAPI WinMain(HINSTANCE hInstance, HINSTANCE hPrevInstance,
                   LPSTR szCmdLine, int iCmdShow) {
    InitCrashDumper(MSP_D_TAG_NAME);
    CONNECTION_NUM.store(0);
    MSP_RUN_FLAG.store(false);
    MSG msg;
    WNDCLASS wndclass;
    HWND handle = nullptr;
    int iRet = 0;

	try {
        g_pMspVersion = new char[128];
        memset(g_pMspVersion, 0, 128 * sizeof(char));
		StringUtil::readStringFromIniFile("VERSION", "version", "000.000.001", g_pMspVersion, MAX_STR_LEN,
			configIniFileName.c_str());
	}
	catch (...) {
		LOG_INF << "Read Config Ini MSP version Error.";
	}
    handle = FindWindow(nullptr, (LPCSTR)g_pMspVersion);
    if (nullptr != handle) {
        MessageBox(nullptr, TEXT("Application is already running"), (LPCSTR)g_pMspVersion, MB_ICONERROR);
        return 0;
    }
    try {
        int logLevelInt = StringUtil::readIntFromIniFile("LOG", "log_level", 0, configIniFileName.c_str());
        if (logLevelInt <= 4 && logLevelInt >= 0) {
            logLevel = (severity_level) logLevelInt;
        }
    } catch (...) {
        std::cout << "Error Occurs When Read Config Ini";
    }

    LogInit();
    AddLogModule("daemon", "./log");

    iRet = WinExec("taskkill /F /IM MSP_S.exe", SW_HIDE);
    LOG_INF << "after kill MSP_S.exe, return:" << iRet;
    
    LOG_INF << "MSP Version: " << std::string(g_pMspVersion);
    LOG_INF << "MSP_D build time: " << __DATE__ << " " << __TIME__;
    InitHostsConfig();
    RegisterWindowClass();
    {
        char *SSL_Enable_Strng = nullptr;
        try {
            SSL_Enable_Strng = new char[MAX_STR_LEN];
            StringUtil::readStringFromIniFile("SSL", "ssl_enable", "false", SSL_Enable_Strng, MAX_STR_LEN,
                    configIniFileName.c_str());
            g_ssl_enable = std::strncmp(SSL_Enable_Strng, StringUtil::TrueStr.c_str(), MAX_STR_LEN) == 0;
        }
        catch (...) {
            LOG_ERR << "Read Config Ini Cert SSL Error";
        }

        delete SSL_Enable_Strng;
        SSL_Enable_Strng = nullptr;

        CertUtil certUtil;
        auto pCertContext = certUtil.LoadCertificationFile("./cert/server.pem");
        if (nullptr != pCertContext) {
            if (certUtil.VerifyCertExpired(pCertContext) != 0) {
                isCertExpired = true;
                LOG_ERR << "isCertExpired";
            }
        }
    }


    wndclass.style = CS_HREDRAW | CS_VREDRAW;
    wndclass.lpfnWndProc = WndProc;
    wndclass.cbClsExtra = 0;
    wndclass.cbWndExtra = 0;
    wndclass.hInstance = hInstance;
    wndclass.hIcon = LoadIcon(nullptr, IDI_APPLICATION);
    wndclass.hCursor = LoadCursor(nullptr, IDC_ARROW);
    wndclass.hbrBackground = (HBRUSH) GetStockObject(WHITE_BRUSH);
    wndclass.lpszMenuName = nullptr;
    wndclass.lpszClassName = (LPCSTR)g_pMspVersion;

    if (!RegisterClass(&wndclass)) {
        MessageBox(nullptr, TEXT("This program requires Windows NT!"), (LPCSTR)g_pMspVersion, MB_ICONERROR);
        return 0;
    }

    // 此处使用WS_EX_TOOLWINDOW 属性来隐藏显示在任务栏上的窗口程序按钮
    hwnd = CreateWindowEx(WS_EX_TOOLWINDOW,
            (LPCSTR)g_pMspVersion, (LPCSTR)g_pMspVersion,
            WS_POPUP,
            CW_USEDEFAULT,
            CW_USEDEFAULT,
            CW_USEDEFAULT,
            CW_USEDEFAULT,
            NULL, NULL, hInstance, nullptr);

    ShowWindow(hwnd, iCmdShow);
    UpdateWindow(hwnd);

	WinExec("taskkill /F /IM MSP_S.exe", SW_HIDE);

    boost::asio::io_context ioc{1};

    if (szCmdLine && szCmdLine[0] != '\0')
        //if (cmdline && strnlen_s(cmdline,1024) >0)
    {
        ProcessCmdLine(szCmdLine);
    }

    LOG_DBG << "WS Daemon service is going to startup";

    std::shared_ptr<iListener> listener = nullptr;

    // Create port
    if (g_ssl_enable) {
        LOG_DBG << "WSS Daemon service is going to startup";
        listener = std::make_shared<SslListener>("127.0.0.1", 17801, ioc);
		WsManager::getInstance()->setSslFlag(true);

    } else {
        LOG_DBG << "WS Daemon service is going to startup";
        listener = std::make_shared<NormalListener>("127.0.0.1", 17801, ioc);
		WsManager::getInstance()->setSslFlag(false);
    }

    std::thread wsThread([&]() {
        listener->run();
        ioc.run();

    });
    wsThread.detach();
    LOG_DBG << "Daemon service is going to GetMessage()";
    RefreshTaskbarIcon();//刷新托盘图标，保证图标正常显示。

    while (GetMessage(&msg, nullptr, 0, 0)) {
        TranslateMessage(&msg);
        DispatchMessage(&msg);
    }

    return msg.wParam;
}

void ProcessCmdLine(const char *cmdline) {
    std::string cmdStr = cmdline;

    const char *startPos = strstr(cmdline, "--ws_port=");
    if (startPos) {
        g_service_port = strtol(startPos + 10, nullptr, 10);
    }

    size_t start = cmdStr.find("--wss");
    g_ssl_enable = (start != std::string::npos) ? true : false;

    start = cmdStr.find("--cert_file=\"");
    if (start != std::string::npos) {
        start += 13;
        size_t end = cmdStr.find('\"', start);
        if (end != std::string::npos) {
            g_ssl_cert_filepath = cmdStr.substr(start, end - start);
        }
    }

    start = cmdStr.find("--key_file=\"");
    if (start != std::string::npos) {
        start += 12;
        size_t end = cmdStr.find('\"', start);
        if (end != std::string::npos) {
            g_ssl_private_key_filepath = cmdStr.substr(start, end - start);
        }

    }
}

