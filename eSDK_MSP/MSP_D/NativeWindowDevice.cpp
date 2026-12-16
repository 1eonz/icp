//
// Created by p00451414 on 2019/6/28.
//

#include "NativeWindowDevice.h"
#include <tchar.h>
#include <iostream>
#include <thread>
#include <chrono>

#include <boost/thread/future.hpp>
#include <boost/interprocess/sync/interprocess_semaphore.hpp>
#include <boost/date_time/posix_time/posix_time.hpp>
#include "ui/BorderlessWindow.h"
#include "http_socket.h"

#include "WsManager.h"

#define UM_SET_PARENT_HWND                WM_APP+1024
#define UM_SEND_PARENT_RECT                WM_APP+1025
#define BOOST_THREAD_DONT_PROVIDE_FUTURE

const std::string NativeDllName = "HOOK_SRC.dll";
extern int default_width;
extern int default_height;

map<HWND, unsigned int> winMap;

void SendMsg2Jssdk(std::string strJson) 
{
}

NativeWindowDevice::NativeWindowDevice(long cid) : id(cid) {

	reader = new Json::Reader();
	hasInit = false;
	funcMap = {
		{ 0x30001, &NativeWindowDevice::SetParentWindowTitle },
		{ 0x30002, &NativeWindowDevice::CreateNativeWindow },
		{ 0x30003, &NativeWindowDevice::ModifyNativeWindow },
		{ 0x30004, &NativeWindowDevice::GetScreenResolution },
		{ 0x30005, &NativeWindowDevice::EndThisLink },
	};
	g_hook = NULL;
}


NativeWindowDevice::~NativeWindowDevice(void) {
	delete reader;
	reader = nullptr;


	//	delete list;
	//	list = nullptr;
	if (g_hook != nullptr) {
		UnhookWindowsHookEx(g_hook);
		g_hook = nullptr;
	}
	winMap.clear();
}


void NativeWindowDevice::ClearWindowHandle(HWND handle)
{
	auto it = winMap.find(handle);
	if (it != winMap.end()) {
		winMap.erase(it);
	}
}


void NativeWindowDevice::ClearAllWindowHandle()
{
	for (auto it = winMap.begin(); it != winMap.end(); it++)
	{
		PostMessage(it->first, WM_DESTROY, NULL, NULL);
	}
	winMap.clear();
}

bool NativeWindowDevice::ProcessRecvMsg(Json::Value &root, Json::Value &jsonRsp) {
	LOG_INF << "NativeWindowDevice msg: " << root.toStyledString();
	unsigned int ret = 404;
	try {
		unsigned int cmd = root["cmd"].asUInt();
		auto iter = funcMap.find(cmd);
        if (iter == funcMap.end() || iter->second == nullptr) {
            return false;
        }

		ret = (this->*(iter->second))(root["param"], jsonRsp);
		jsonRsp["description"] = root["description"];
		jsonRsp["rsp"] = root["cmd"].asUInt();
		jsonRsp["result"] = Json::Value(ret);	
		if (ret == MSP_NO_RSP) {
			return false;
		}
	}
	catch (...) {
		LOG_ERR << "process msg failed!";
		return false;
	}
	return true;

}

int NativeWindowDevice::SetParentWindowTitle(Json::Value &param, Json::Value &jsonRsp) {
	UpgradeLock upgrade(hookSharedMutex);
	if (hasInit) {
		//todo
		return 0;
	}
	UpgradedLock upgraded(upgrade);
	std::string parentWindowTitle = param["parentTitleName"].asCString();
	//todo 64ºÍ32Î»
	HMODULE hdll = LoadLibrary(_T(NativeDllName.c_str()));
	if (nullptr == hdll) {
		//todo log
		std::cout << "Not found" << std::endl;
	}

	auto hproc = (HOOKPROC)GetProcAddress(hdll, "CallWndRefProc");


	int a = GetLastError();

	std::cout << "error: " << a << std::endl;

	HWND hwnd = FindWindow(nullptr, parentWindowTitle.c_str());

	if (hwnd == nullptr) {
		std::cout << "hwnd is null" << std::endl;
		return 12345;
	}

	DWORD dwThreadID = GetWindowThreadProcessId(hwnd, NULL);

	std::cout << "dwThreadID: " << dwThreadID << GetLastError() << std::endl;
	// g_hook = SetWindowsHookEx(WH_CALLWNDPROCRET, hproc, hdll, dwThreadID);
	std::cout << "HOOK_SRC: " << g_hook << GetLastError() << std::endl;
	return 0;
}
int NativeWindowDevice::GetScreenResolution(Json::Value &param, Json::Value &jsonRsp) {
	int screenNum = GetSystemMetrics(SM_CMONITORS);

	auto mainScreen = Json::Value();
	mainScreen["x"] = GetSystemMetrics(SM_CXSCREEN);
	mainScreen["y"] = GetSystemMetrics(SM_CYSCREEN);
	auto totalScreen = Json::Value();
	totalScreen["x"] = GetSystemMetrics(SM_CXVIRTUALSCREEN);
	totalScreen["y"] = GetSystemMetrics(SM_CYVIRTUALSCREEN);
	jsonRsp["screenNum"] = Json::Value(Json::Int64(screenNum));
	jsonRsp["mainScreen"] = mainScreen;
	jsonRsp["totalScreen"] = totalScreen;
	return MSP_SUCCESS;
}

HWND NativeWindowDevice::CreateNativeWindow(std::string winName, int width, int height, int x, int y) {
	boost::interprocess::interprocess_semaphore m_semaphore(0);
	HWND windowHandle = NULL;

	std::thread creat_f([&]() {
		try {
			BorderlessWindow window(winName, width, height, x, y, id);
			windowHandle = window.handle.get();

			m_semaphore.post();
			ShowWindow(windowHandle, SW_SHOW);
			MSG msg;
			while (GetMessage(&msg, nullptr, 0, 0)) {
				window.HandleMsg(msg);
				TranslateMessage(&msg);
				DispatchMessage(&msg);
			}
		}
		catch (std::system_error borderlessError) {
			LOG_ERR << borderlessError.what() << "  " << borderlessError.code();
		}
	});
	creat_f.detach();
	boost::posix_time::ptime deadline =
		boost::posix_time::second_clock::local_time() + boost::posix_time::milliseconds(500);
	m_semaphore.timed_wait(deadline);
	return windowHandle;
}

bool NativeWindowDevice::isPluginsMode(Json::Value &param)
{
	if (param.isMember("mode")) {
		std::string value = param["mode"].asString();
		LOG_INF <<"mode: "<< value.c_str();

		if (0 == value.compare(0, 7, "plugins")) {
			LOG_INF << "plugins mode";
			return true;
		}
	}
	return false;
}

bool NativeWindowDevice::HandlePluginsMode(Json::Value &param, Json::Value &jsonRsp)
{
	if (isPluginsMode(param)) {
			jsonRsp["windowHandle"] = Json::Value(Json::Int64(0));
			jsonRsp["resID"] = param["resID"];
			jsonRsp["windowName"] = param["windowName"];
			jsonRsp["mode"] = param["mode"];
			return true;
	}

	return false;
}

int NativeWindowDevice::CreateNativeWindow(Json::Value &param, Json::Value &jsonRsp) {

	if (param["resID"].empty()) {
		LOG_ERR << "resID is empty";
		return MSP_ERR_INVALID_PARAM;
	}

	if (HandlePluginsMode(param, jsonRsp)) {
		return MSP_SUCCESS;
	}

	std::string winName;

	if (!param["windowName"].empty()) {
		winName = param["windowName"].asCString();
	}
	else {
		winName = "Remote video";
	}
	int height = default_height;
	int width = default_width;
	if (!param["width"].empty() && !param["height"].empty()) {
		height = param["height"].asInt();
		width = param["width"].asInt();
        if (height < 1 || width < 1) {
            LOG_ERR << "width = " << width << ", height = " << height << ". less than 1";
            return MSP_ERR_INVALID_PARAM;
        }
	}

	int x = -1;
	int y = -1;

	if (!param["x"].empty() && !param["y"].empty()) {
		x = param["x"].asInt();
		y = param["y"].asInt();
	}

	HWND windowHandle = CreateNativeWindow(winName, width, height, x, y);

	if (windowHandle == nullptr) {
        LOG_ERR << "windowHandle is " << windowHandle;
		return MSP_SUCCESS;
	}
	else {
		unsigned int cid = param["resID"].asUInt();
		winMap.insert(map<HWND, unsigned int>::value_type(windowHandle, cid));

		jsonRsp["windowHandle"] = Json::Value(Json::Int64(windowHandle));
		jsonRsp["resID"] = param["resID"];
		jsonRsp["windowName"] = param["windowName"];
		jsonRsp["mode"] = std::string("window");
		return MSP_SUCCESS;
	}
}

int NativeWindowDevice::ModifyNativeWindow(Json::Value &param, Json::Value &jsonRsp) {
	if (param["cid"].empty()) {
		LOG_ERR << "cid is null";
		return MSP_ERR_INVALID_PARAM;
	}

	unsigned int cid = param["cid"].asUInt();
	HWND hwnd;
	for (auto it = winMap.begin(); it != winMap.end(); it++)
	{
		if (it->second == cid) {
			hwnd = it->first;
			break;
		}
	}

	if (!IsWindow(hwnd)) {
		LOG_ERR << "hwnd " << hwnd << " not exists";
		return MSP_ERR_INVALID_PARAM;
	}
	RECT rect = { 0 };
	GetWindowRect(hwnd, &rect);
	int x = param["x"].empty() ? rect.left : (int)(param["x"].asInt());
	int y = param["y"].empty() ? rect.top : param["y"].asInt();



	int width = param["width"].empty() ? (rect.right - rect.left) : param["width"].asInt();
	int height = param["height"].empty() ? (rect.bottom - rect.top) : param["height"].asInt();

    if (height < 1 || width < 1) {
        LOG_ERR << "width = " << width << ", height = " << height << ". less than 1";
        return MSP_ERR_INVALID_PARAM;
    }

    int scree_width = GetSystemMetrics(SM_CXFULLSCREEN);
    int screen_height = GetSystemMetrics(SM_CYFULLSCREEN);
    LOG_INF << "scree_width is " << scree_width << ", screen_height is "<< screen_height;

    width = width >= scree_width ? scree_width : width;
    height = height >= screen_height ? screen_height : height;

	SetWindowPos(hwnd, HWND_TOPMOST, x, y, width, height, 0);
	SetWindowPos(hwnd, HWND_NOTOPMOST, x, y, width, height, 0);

	return MSP_SUCCESS;
}

void NativeWindowDevice::NativeWindowLoop() {

	MSG msg;
	while (GetMessage(&msg, 0, 0, 0)) {
		TranslateMessage(&msg);
		DispatchMessage(&msg);
	}
}

int NativeWindowDevice::EndThisLink(Json::Value &param, Json::Value &jsonRsp)
{
	WsManager::getInstance()->closeSslSession(id);
	return MSP_SUCCESS; 
} 

int NativeWindowDevice::UpgradeMSPAutomatic(Json::Value &param, Json::Value &jsonRsp)
{
	LOG_INF << "[" << __FUNCTION__ << "] entry.";
	std::string strDir = "C:\\dc_temp";
	char installFilePath[1024] = "updateMsp.bat";
	if (param["downloadUrl"].empty()) {
		LOG_ERR << "downloadUrl is null";
		return MSP_ERR_INVALID_PARAM;
	}
	if (param["local_ip"].empty()) {
		LOG_ERR << "local_ip is null";
		return MSP_ERR_INVALID_PARAM;
	}
	std::string strUrl = param["downloadUrl"].asString();
	std::string local_ip = param["local_ip"].asString();
	std::string strFileName = strUrl.substr(strUrl.find_last_of("/")+1);
	if (param["downloadDir"].empty()) {
		LOG_INF << "save MSP pkg use default path: " << strDir;
	} else {
		strDir = param["downloadDir"].asString();
		LOG_INF << "directory of save MSP pkg is: " << strDir;
	}
	strFileName = "eSDK_ICP_MSP.zip";
	LOG_INF << "[" << __FUNCTION__ << "] " << "downloadUrl=" << strUrl << ", downloadDir=" << strDir << ", installPkgFileName=" << strFileName << ", local_ip=" << local_ip;
	jsonRsp["deamonResultParams"] = Json::objectValue;
	int iRet = m_HttpSocket.DownloadMspInstallPkgFile(strUrl, strDir, strFileName, local_ip);
	if (0 != iRet) {
		switch (iRet) {
		case 400:
			jsonRsp["deamonResultParams"]["errCode"] = "400";
			jsonRsp["deamonResultParams"]["errReason"] = "Failed to access the target server.";
			break;
		case 417:
			jsonRsp["deamonResultParams"]["errCode"] = "417";
			jsonRsp["deamonResultParams"]["errReason"] = "Failed to save and write the file.";
			break;
		case 418:
			jsonRsp["deamonResultParams"]["errCode"] = "418";
			jsonRsp["deamonResultParams"]["errReason"] = "The local disk space is less than 300 MB.";
			break;
		case 404:
			jsonRsp["deamonResultParams"]["errCode"] = "404";
			jsonRsp["deamonResultParams"]["errReason"] = "The MSP installation package of the corresponding version is not uploaded to the server.";
			break;
		}
		return MSP_ERR_FOR_OTHER_REASON;
	}
	LOG_INF << "[" << __FUNCTION__ << "] " << "exe script name:" << installFilePath;
	iRet = WinExec(installFilePath, SW_HIDE);//SW_SHOWNORMAL
	LOG_INF << "[" << __FUNCTION__ << "] leave.";
	return MSP_SUCCESS; 
} 
