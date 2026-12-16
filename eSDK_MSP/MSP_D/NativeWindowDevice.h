//
// Created by p00451414 on 2019/6/28.
//

#ifndef ESDK_MSP_NATIVEWINDOWDEVICE_H
#define ESDK_MSP_NATIVEWINDOWDEVICE_H
#pragma once

#include "wsService_d.h"
#include <boost/ref.hpp>
#include <boost/asio.hpp>

#define WIN32_LEAN_AND_MEAN
#include <list>
#include <Windows.h>
#include "http_socket.h"

using namespace std;

class NativeWindowDevice {
public:
	NativeWindowDevice(long);

	~NativeWindowDevice(void);

public:
	bool ProcessRecvMsg(Json::Value &, Json::Value &);

	int SetParentWindowTitle(Json::Value &, Json::Value &);

	int CreateNativeWindow(Json::Value &, Json::Value &);

	int ModifyNativeWindow(Json::Value &, Json::Value &);

	int GetScreenResolution(Json::Value &, Json::Value &);

	int EndThisLink(Json::Value &, Json::Value &);

	int UpgradeMSPAutomatic(Json::Value &, Json::Value &);

private:
	HWND CreateNativeWindow(std::string, int, int, int, int);

	bool isPluginsMode(Json::Value &);
	bool HandlePluginsMode(Json::Value &, Json::Value &);

	Json::Reader *reader;
	bool hasInit;
	boost::shared_mutex hookSharedMutex;
	boost::shared_mutex hwndSharedMutex;
	boost::shared_mutex hwndListMutex;
	std::map<unsigned int, int (NativeWindowDevice::*)(Json::Value &, Json::Value &)> funcMap;
	HHOOK g_hook;//╧рть╬Д╠З    
	void NativeWindowLoop();
	long id;
	HttpSocket m_HttpSocket;
public:
	static void ClearWindowHandle(HWND handle);
	static void ClearAllWindowHandle();
};


#endif //ESDK_MSP_NATIVEWINDOWDEVICE_H
