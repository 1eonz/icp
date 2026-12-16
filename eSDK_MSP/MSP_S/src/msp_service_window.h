/********************************************************************
filename		: 	msp_service_window.h
author			:	caohui
created		    :	2021/09/21
description		:	窗口服务处理
copyright		:	Copyright (C) 2020-2022
history			:	2020/1/1 初始版本
*********************************************************************/
#ifndef MSP_SERVICE_WINDOW_H
#define MSP_SERVICE_WINDOW_H

#define WIN32_LEAN_AND_MEAN
#include <Windows.h>
#include <map>
#include <memory>
#include "json.h"
#include "window/VideoWindowHelper.h"

class MsgDispatcher;
class MspServiceWindow
{
public:
	MspServiceWindow(int id, MsgDispatcher* pMsgDispatcher);
	~MspServiceWindow();

public:
	bool ProcessRecvMsg(Json::Value &, Json::Value &);

	int SetParentWindowTitle(Json::Value &, Json::Value &);

	int CreateNativeWindow(Json::Value &, Json::Value &);

	int ModifyNativeWindow(Json::Value &, Json::Value &);

	int GetScreenResolution(Json::Value &, Json::Value &);

	int CloseNativeWindow(Json::Value& param, Json::Value& jsonRsp);

	int ShowWindowOnTop(Json::Value& param, Json::Value& rsp);

	int SetWindowsDragEnable(Json::Value& param, Json::Value& jsonRsp);

	int UpdateCreateCid2UserWindowId(int& cid, int& userWindowId, VideoWindowInfo& windowInfo);//返回值；-1：数据有问题；0：没有发现已创建的视频窗口 1：发现有视频窗口已经创建，已经更新了cid。

	void deleteCid2WindowInfo(int cid);
	void deleteALLCid2WindowInfo();

	int HideVideoWindow(Json::Value& param, Json::Value& jsonRsp);

	int ShowWindowBorder(Json::Value& param, Json::Value& jsonRsp);

	int StopUseUserWindow(Json::Value& param, Json::Value& jsonRsp);

    int GetAllWindowName(Json::Value &param, Json::Value &rsp);

private:
	bool GetCid(Json::Value& root);

	int sessionId;
	std::map<unsigned int, int (MspServiceWindow::*)(Json::Value &, Json::Value &)> funcMap;

	std::map<int, VideoWindowInfo> m_Hwnd2WindowInfoMap;// windowHandle windowInfo
	std::map<int, int> m_UserWindowId2CidMap;// userWindowId cid 
	std::unique_ptr<VideoWindowHelper> videoWindowHelper;
	MsgDispatcher* m_pMsgDispatcher;

	std::mutex m_Hwnd2WindowInfoMapLock;
};

enum WindowServiceCmd {
    WINDOW_SERVICE_CMD_START,
    SET_PARENT_WINDOW_TITLE,
    CREATE_NATIVE_WINDOW,
    MODIFY_NATIVE_WINDOW,
    GET_SCREEN_RESOLUTION,
    CLOSE_NATIVE_WINDOW,
    SHOW_WINDOW_ON_TOP,
    SET_WINDOW_DRAG_ENABLE,
    HIDE_VIDEO_WINDOW,
    SHOW_WINDOW_BORDER,
    STOP_USE_USER_WINDOW,
    GET_ALL_WINDOW_NAME,
    WINDOW_SERVICE_CMD_END
};

#endif // !MSP_SERVICE_WINDOW_H
