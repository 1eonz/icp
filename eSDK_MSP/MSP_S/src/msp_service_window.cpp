/********************************************************************
filename		: 	msp_service_window.h
author			:	caohui
created		    :	2021/09/21
description		:	窗口管理
copyright		:	Copyright (C) 2020-2022
history			:	2020/1/1 初始版本
*********************************************************************/
#include "msp_service_window.h"
#include "MsgDispatcher.h"
#include "msp_service_s.h"
#include "AppContext.h"
#include "WsManager.h"

namespace {
	const int default_x = 500;
	const int default_y = 500;
	const int default_width = 640;
	const int default_height = 360;
	const int default_scrollX = 0;
	const int default_scrollY = 0;
}

extern bool g_wssflow_ssl_enable;

typedef struct _closeMsg {
	int rsp;
	int userWindowId;
	int windowHandle;
	int sessionId;
	int result;//0:success -1:failure
	std::string strReqid;
}CLOSEMSG;

DWORD WINAPI SendReturnMsgThread(LPVOID pParam)
{
	CLOSEMSG* pCloseMsg = (CLOSEMSG*)pParam;
	char rspBuf[20] = "";
	char resultBuf[20] = "";
	char userWindowIdBuf[20] = "";
	char windowHandleBuf[20] = "";
	int sessionId = pCloseMsg->sessionId;
	itoa(pCloseMsg->rsp, rspBuf, 10);
	itoa(pCloseMsg->result, resultBuf, 10);
	itoa(pCloseMsg->windowHandle, windowHandleBuf, 10);
	itoa(pCloseMsg->userWindowId, userWindowIdBuf, 10);
	Sleep(50);
	std::string strCloseRep =
		"{\
			\"rsp\" : " + std::string(rspBuf) + ",\
			\"result\" : " + std::string(resultBuf) + ",\
			\"windowHandle\" : " + std::string(windowHandleBuf) + ",\
			\"userWindowId\" : " + std::string(userWindowIdBuf) + "\
		}";
	WsManager::getInstance()->send(sessionId, strCloseRep);
	delete pCloseMsg;
	return 0;
}

MspServiceWindow::MspServiceWindow(int id, MsgDispatcher *pMsgDispatcher) : m_pMsgDispatcher(pMsgDispatcher)
, sessionId(id)
, videoWindowHelper(new VideoWindowHelper)
{
    funcMap = {
        { SET_PARENT_WINDOW_TITLE, &MspServiceWindow::SetParentWindowTitle },
        { CREATE_NATIVE_WINDOW, &MspServiceWindow::CreateNativeWindow },
        { MODIFY_NATIVE_WINDOW, &MspServiceWindow::ModifyNativeWindow },
        { GET_SCREEN_RESOLUTION, &MspServiceWindow::GetScreenResolution },
        { CLOSE_NATIVE_WINDOW, &MspServiceWindow::CloseNativeWindow },
        { SHOW_WINDOW_ON_TOP, &MspServiceWindow::ShowWindowOnTop },
        { SET_WINDOW_DRAG_ENABLE, &MspServiceWindow::SetWindowsDragEnable },
        { HIDE_VIDEO_WINDOW, &MspServiceWindow::HideVideoWindow },
        { SHOW_WINDOW_BORDER, &MspServiceWindow::ShowWindowBorder },
        { STOP_USE_USER_WINDOW, &MspServiceWindow::StopUseUserWindow },
        { GET_ALL_WINDOW_NAME, &MspServiceWindow::GetAllWindowName },
    };
    m_Hwnd2WindowInfoMap.clear();
    m_UserWindowId2CidMap.clear();
}

MspServiceWindow::~MspServiceWindow()
{

}

bool MspServiceWindow::ProcessRecvMsg(Json::Value &root, Json::Value &jsonRsp)
{
    MSP_LOG_INFO << "window msg";
	unsigned int ret = 404;
	try {
		unsigned int cmd = root["cmd"].asUInt() & 0xff ;
		auto iter = this->funcMap.find(cmd);

		if (iter == this->funcMap.end() || iter->second == nullptr) {
			MSP_LOG_ERROR << "MspServiceWindow msg: " << root.toStyledString() << ", find is NULL.";
			return false;
		}
		GetCid(root);
		if (!root["reqId"].isNull()) {
			root["param"]["reqId"] = root["reqId"];
		}

		ret = (this->*(iter->second))(root["param"], jsonRsp);
		jsonRsp["description"] = root["description"];

		if (!root["reqId"].isNull()) jsonRsp["reqId"] = root["reqId"];

		MSP_LOG_INFO << "MspServiceWindow msg: " << root;
		jsonRsp["rsp"] = root["cmd"].asUInt();
		jsonRsp["result"] = Json::Value(ret);
		if (ret == MSP_NO_RSP) {
			MSP_LOG_ERROR << "ret is MSP_NO_RSP";
			return false;
		}
	}
	catch (...) {
		MSP_LOG_ERROR << "process msg failed!";
		return false;
	}
	return true;
}

int MspServiceWindow::SetParentWindowTitle(Json::Value &, Json::Value &)
{
	return MSP_SUCCESS;
}


int MspServiceWindow::CreateNativeWindow(Json::Value& param, Json::Value& jsonRsp)
{
	bool bErr1 = false, bErr2 = false;
	INT32 cid = 0;
	INT32 userWindowId = 0;
	bool hide = false;
	bool enableDrag = true;
	std::string strReqId = "";

	if (param["mode"].empty()) {
		MSP_LOG_ERROR << "mode is empty";
		return MSP_ERR_INVALID_PARAM;
	}
	
	if (!param["repeatsMonitor"].empty()) {
		jsonRsp["repeatsMonitor"] = param["repeatsMonitor"];
	}
	if (!param["resID"].empty()) {
		cid = param["resID"].asInt();
	}
	if (!param["cid"].empty()) {
		cid = param["cid"].asInt();
	}
	if (!param["userWindowId"].empty()) {
		userWindowId = param["userWindowId"].asInt();
	}
	if (0 == cid && 0 == userWindowId) {
		MSP_LOG_INFO << "[CreateNativeWindow] failure, cid resID and userWindowId all empty";
		return MSP_ERR_INVALID_PARAM;
	}
	if (!param["reqId"].empty()) {
		MSP_LOG_INFO << "TEST PRINT WINDOWINFO REQID:" << param["reqId"].asString();
		strReqId = param["reqId"].asString();
	}
	MSP_LOG_INFO << "[CreateVideoWindow][in] cid:" << cid << ", userWindowId:" << userWindowId;

	std::string modeValue = param["mode"].asString();
	if (modeValue == std::string("plugins")) {
		jsonRsp["windowHandle"] = Json::Value(Json::Int64(0));
		jsonRsp["resID"] = param["resID"];
		jsonRsp["windowName"] = param["windowName"];
		jsonRsp["mode"] = param["mode"];
		MSP_LOG_INFO << "msp_s mode is plugins";
		return MSP_SUCCESS;
	}
	VideoWindowInfo windowInfo;
	windowInfo.cid = cid;
	windowInfo.windowHandle = 0;
	windowInfo.name = "Remote video";
	windowInfo.x = default_x;
	windowInfo.y = default_y;
	windowInfo.height = default_height;
	windowInfo.width = default_width;
	windowInfo.ishowToolbar = 1;
	windowInfo.buttonIDs = 0;
	windowInfo.hide = false;
	windowInfo.enableDrag = true;
	windowInfo.strReqId = strReqId;
	windowInfo.createId = -1;

	if (!param["windowName"].empty()) {
		windowInfo.name = param["windowName"].asCString();
	}
	if (!param["x"].empty()) {
		windowInfo.x = param["x"].asInt();
	}
	if (!param["y"].empty()) {
		windowInfo.y = param["y"].asInt();
	}
	if (!param["height"].empty()) {
		windowInfo.height = param["height"].asInt();
	}
	if (!param["width"].empty()) {
		windowInfo.width = param["width"].asInt();
	}
	if (!param["showToolbar"].empty()) {
		windowInfo.ishowToolbar = param["showToolbar"].asUInt();
	}
	if (!param["buttonIDs"].empty()) {
		windowInfo.buttonIDs = param["buttonIDs"].asUInt();
	}
	if (!param["hide"].empty()) {
		windowInfo.hide = param["hide"].asBool();
	}
	if (!param["enableDrag"].empty()) {
		windowInfo.enableDrag = param["enableDrag"].asBool();
	}
	if (!param["createId"].empty()) {
		windowInfo.createId = param["createId"].asInt();
	}

	if (!param["videoResizeMode"].empty()) {

		jsonRsp["videoResizeMode"] = param["videoResizeMode"].asInt();
	}
	else {
		jsonRsp["videoResizeMode"] = 0;
	}

	
	MSP_LOG_INFO << "[CreateVideoWindow][in] param={ modeValue:" << modeValue << ", cid:" << cid << ", userWindowId:" << userWindowId << ", x:" << windowInfo.x << ", y:" << windowInfo.y << ", width:" << windowInfo.width << ", height:" << windowInfo.height << ", ishowToolbar:" << windowInfo.ishowToolbar << ", buttonIDs:" << windowInfo.buttonIDs << "},currentThread:" << GetCurrentThreadId();
	if (modeValue == "window") {//弹窗模式
		windowInfo.workMode = Work_window_mode;
		//处理：首次创建用户视频窗口、首次创建业务视频窗口、新业务使用用户视频窗口
		int ret = UpdateCreateCid2UserWindowId(cid, userWindowId, windowInfo);
		if (MSP_ERR_INVALID_PARAM == ret) {
			return MSP_ERR_INVALID_PARAM;
		}
		jsonRsp["resID"] = Json::Value(Json::Int(cid));
		jsonRsp["mode"] = param["mode"];
		jsonRsp["posX"] = windowInfo.x;
		jsonRsp["posY"] = windowInfo.y;
		jsonRsp["width"] = windowInfo.width;
		jsonRsp["height"] = windowInfo.height;
		jsonRsp["showToolbar"] = windowInfo.ishowToolbar;
		jsonRsp["buttonIDs"] = windowInfo.buttonIDs;
		jsonRsp["hide"] = windowInfo.hide;
		jsonRsp["enableDrag"] = windowInfo.enableDrag;
		if (0 != userWindowId) {
			jsonRsp["userWindowId"] = userWindowId;
		}
		jsonRsp["windowName"] = windowInfo.name;
		jsonRsp["windowHandle"] = Json::Value(Json::Int64(windowInfo.windowHandle));
	}
	else if (modeValue == "wssflow")//H5内嵌推流模式
	{
		int iPort = -1;
		if (nullptr != WsManager::getInstance()->AddYuvListener(cid, iPort))
		{
			MSP_LOG_INFO << "create wssflow listener port success, dst_resID:" << cid << " port=" << iPort;
			jsonRsp["wssflowPort"] = iPort;
		}
		else {
			MSP_LOG_ERROR << "create wssflow listener port failure, cid:" << cid;
			jsonRsp["resID"] = cid;
			jsonRsp["windowHandle"] = 0;
			jsonRsp["mode"] = param["mode"];
			jsonRsp["width"] = windowInfo.width;
			jsonRsp["height"] = windowInfo.height;
			jsonRsp["wssflowSslEnable"] = (true == g_wssflow_ssl_enable) ? true : false;
			// 端口分配失败时向上层返回错误，由JSSDK计入失败并重试，避免误认为窗口创建成功
			return MSP_ERR_NO_RESOURCE;
		}
		jsonRsp["resID"] = cid;
		jsonRsp["windowHandle"] = 0;
		jsonRsp["mode"] = param["mode"];
		jsonRsp["width"] = windowInfo.width;
		jsonRsp["height"] = windowInfo.height;
		if (true == g_wssflow_ssl_enable) {
			jsonRsp["wssflowSslEnable"] = true;
		}
		else {
			jsonRsp["wssflowSslEnable"] = false;
		}
	}
	else {
		MSP_LOG_ERROR << "msp_s mode is invalid";
		return MSP_ERR_INVALID_PARAM;
	}
	MSP_LOG_INFO << "[CreateVideoWindow][out] param={ modeValue:" << modeValue << ", cid:" << cid << ", userWindowId:" << userWindowId << ", x:" << windowInfo.x << ", y:" << windowInfo.y << ", width:" << windowInfo.width << ", height:" << windowInfo.height << ", ishowToolbar:" << windowInfo.ishowToolbar << ", buttonIDs:" << windowInfo.buttonIDs << "},currentThread:" << GetCurrentThreadId();
	return MSP_SUCCESS;
}

int MspServiceWindow::CloseNativeWindow(Json::Value& param, Json::Value& jsonRsp)
{//只针对用户窗口的销毁
	MSP_LOG_ENTER;
	INT32 userWindowId = 0;
	HWND windowHandle = 0;
	std::string strReqid = "";

	if (!param["reqId"].isNull()) {
		strReqid = param["reqId"].asString();
	}

	if (!param["userWindowId"].empty()) {
		userWindowId = param["userWindowId"].asInt();
	}
	if (0 == userWindowId) {
		MSP_LOG_INFO << "[CloseNativeWindow] failure, cid resID and userWindowId all empty";
		return MSP_ERR_INVALID_PARAM;
	}

	if (-1 == userWindowId) {//销毁全部用户窗口
		std::map<int, VideoWindowInfo>::iterator itwinMap = m_Hwnd2WindowInfoMap.begin();
		while (itwinMap != m_Hwnd2WindowInfoMap.end()) {
			MSP_LOG_INFO << "[CloseNativeWindow] destroy winHandle:" << itwinMap->second.cid;
			PostMessage((HWND)itwinMap->second.windowHandle, WM_DESTROY, NULL, NULL);
			itwinMap++;
		}
		AppContext_T.GetVideoWindowMgr()->othersDeleteMspWindow(-1);
		m_Hwnd2WindowInfoMap.clear();
		m_UserWindowId2CidMap.clear();
		MSP_LOG_INFO << "[CloseNativeWindow] destroy all user video Window.";
		return MSP_SUCCESS;
	}

	CLOSEMSG* pCloseMSG = new CLOSEMSG();
	pCloseMSG->result = -1;
	std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.find(userWindowId);
	if (itMap != m_UserWindowId2CidMap.end()) {//找到对应的窗口参数
		std::map<int, VideoWindowInfo>::iterator itwinMap = m_Hwnd2WindowInfoMap.begin();
		while (itwinMap != m_Hwnd2WindowInfoMap.end()) {
			if (itMap->second == itwinMap->second.cid) {//找到窗口对应句柄
				windowHandle = (HWND)itwinMap->first;
				MSP_LOG_INFO << "[CloseNativeWindow] Postmessage WM_DESTROY to HWND:" << windowHandle << ", cid:" << itwinMap->second.cid;
				PostMessage(windowHandle, WM_DESTROY, NULL, NULL);
				AppContext_T.GetVideoWindowMgr()->othersDeleteMspWindow(itwinMap->second.cid);
				m_Hwnd2WindowInfoMap.erase(itwinMap);
				pCloseMSG->result = 0;
				break;
			}
			itwinMap++;
		}
		if (itwinMap == m_Hwnd2WindowInfoMap.end()) {
			pCloseMSG->result = MSP_ERR_RESOURCE_NOT_EXIST;
			MSP_LOG_INFO << "[CloseNativeWindow] failure, m_Hwnd2WindowInfoMap not find userWindowId:" << userWindowId << ", cid:" << itMap->second;
		}
		MSP_LOG_INFO << "[CloseNativeWindow] m_UserWindowId2CidMap erase userWindowId:" << userWindowId << ", cid:" << itMap->second;
		m_UserWindowId2CidMap.erase(itMap);
	} else {
		MSP_LOG_ERROR << "[CloseNativeWindow] destroy user window failure, because in m_UserWindowId2CidMap not find userWindowId:" << userWindowId;
	}
	pCloseMSG->rsp = 20481;
	pCloseMSG->sessionId = sessionId;
	pCloseMSG->userWindowId = (int)userWindowId;
	pCloseMSG->windowHandle = (int)windowHandle;
	pCloseMSG->strReqid = strReqid;
	CreateThread(NULL, 0, SendReturnMsgThread, pCloseMSG, 0, NULL);
	return MSP_SUCCESS;
}

//调整窗口大小和位置
int MspServiceWindow::ModifyNativeWindow(Json::Value & param, Json::Value & jsonRsp)
{
	MSP_LOG_ENTER;
	RECT out_rect;
	std::string showStyle;

	if (param["cid"].empty()) {
		MSP_LOG_ERROR << "[ModifyNativeWindow] cid is empty";
		return MSP_ERR_INVALID_PARAM;
	}

	if (!param["x"].empty()) {
		out_rect.left = param["x"].asInt();
	}
	else {
		MSP_LOG_ERROR << "ModifyNativeWindow x is null";
		return MSP_ERR_INVALID_PARAM;
	}

	if (!param["y"].empty()) {
		out_rect.top = param["y"].asInt();
	}
	else {
		MSP_LOG_ERROR << "ModifyNativeWindow y is null";
		return MSP_ERR_INVALID_PARAM;
	}

	if (!param["height"].empty()) {
		out_rect.bottom = out_rect.top + param["height"].asInt();
	}
	else {
		MSP_LOG_ERROR << "ModifyNativeWindow height is null";
		return MSP_ERR_INVALID_PARAM;
	}

	if (!param["width"].empty()) {
		out_rect.right = out_rect.left + param["width"].asInt();
	}
	else {
		MSP_LOG_ERROR << "ModifyNativeWindow width is null";
		return MSP_ERR_INVALID_PARAM;
	}

	if (!param["showStyle"].empty()) {//带showStyle字段
		showStyle = param["showStyle"].asString();
		if(0 == showStyle.compare("")){
			MSP_LOG_INFO << "ModifyNativeWindow param={ x:" << out_rect.left << ", y:" << out_rect.top << ", right:" << out_rect.right << ", bottom:" << out_rect.bottom << " }" << ",currentThread:" << GetCurrentThreadId();
			videoWindowHelper->othersUpdateWindowPosAndSize(out_rect.left, out_rect.top, out_rect.right - out_rect.left, out_rect.bottom - out_rect.top, param["cid"].asUInt()); 
		}
		else if (0 == showStyle.compare("hideAll")) {
			if (Work_follow_mode != AppContext_T.GetWorkMode()) {//非窗口跟随模式，返回
				return MSP_SUCCESS;
			}
			MSP_LOG_INFO << "ModifyNativeWindow hide all windows";
			videoWindowHelper->othersHideWindows();
			return MSP_SUCCESS;
		}
		else if (0 == showStyle.compare("normalAll")) {
			if (Work_follow_mode != AppContext_T.GetWorkMode()) {//非窗口跟随模式，返回
				return MSP_SUCCESS;
			}
			MSP_LOG_INFO << "ModifyNativeWindow normal all windows";
			videoWindowHelper->othersRecoverWindows();
			return MSP_SUCCESS;
		}
		else if (0 == showStyle.compare("scroll")) {
			if (Work_follow_mode != AppContext_T.GetWorkMode()) {//非窗口跟随模式，返回
				return MSP_SUCCESS;
			}
			MSP_LOG_INFO << "ModifyNativeWindow scroll change";
			videoWindowHelper->othersScrollChangeWindows(out_rect.left, out_rect.top, out_rect.right - out_rect.left, out_rect.bottom - out_rect.top, param["cid"].asUInt());
			return MSP_SUCCESS;
		}
	}
	else {//不带showStyle
		MSP_LOG_INFO << "ModifyNativeWindow param={ x:" << out_rect.left << ", y:" << out_rect.top << ", right:" << out_rect.right << ", bottom:" << out_rect.bottom << " }" << ",currentThread:" << GetCurrentThreadId();
		videoWindowHelper->othersUpdateWindowPosAndSize(out_rect.left, out_rect.top, out_rect.right - out_rect.left, out_rect.bottom - out_rect.top, param["cid"].asUInt());
	}

	return MSP_SUCCESS;
}

int MspServiceWindow::GetScreenResolution(Json::Value &param, Json::Value &jsonRsp)
{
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

int MspServiceWindow::ShowWindowOnTop(Json::Value& param, Json::Value& rsp)
{
	MSP_LOG_INFO << "ShowWindowOnTop";
	rsp["cid"] = param["cid"];
	rsp["isOnTop"] = param["isOnTop"];
	INT32 cid = param["cid"].asInt();
	bool isOnTop = param["isOnTop"].asBool();

	videoWindowHelper->othersShowOnTop(cid, isOnTop);
	return MSP_SUCCESS;
}

int MspServiceWindow::SetWindowsDragEnable(Json::Value& param, Json::Value& jsonRsp)
{
	HWND windowHandle = nullptr;
	if (param["cid"].empty() || param["isDrag"].empty()) {
		MSP_LOG_INFO << "param is empty";
		return MSP_ERR_INVALID_PARAM;
	}
	jsonRsp["cid"] = param["cid"];
	jsonRsp["isDrag"] = param["isDrag"];
	INT64 cid = param["cid"].asInt64();
	bool bEnableDrag = param["isDrag"].asBool();
	MSP_LOG_INFO << "SetWindowsDragEnable set windowEnableDrag:" << bEnableDrag;
	videoWindowHelper->setWindowsDragEnable(cid, bEnableDrag);
	return MSP_SUCCESS;
}

int MspServiceWindow::HideVideoWindow(Json::Value& param, Json::Value& jsonRsp)
{
	bool bNotShow = true;
	INT32 cid = param["cid"].asInt();
	if (param["cid"].empty()) {
		MSP_LOG_INFO << "param is empty";
		return MSP_ERR_INVALID_PARAM;
	}
	jsonRsp["cid"] = cid;
	videoWindowHelper->hideWindow(cid);
	return MSP_SUCCESS;
}

int MspServiceWindow::ShowWindowBorder(Json::Value& param, Json::Value& jsonRsp)
{
	INT64 cid = 0;
	bool bEnableShowBorder = true;
	if (!param["resID"].empty()) {
		cid = param["resID"].asInt64();
	} else if (!param["cid"].empty()) {
		cid = param["cid"].asInt64();
	} else {
		MSP_LOG_INFO << "resID is empty";
		return MSP_ERR_INVALID_PARAM;
	}
	if (param["border"].empty()) {
		MSP_LOG_INFO << "border is empty";
		return MSP_ERR_INVALID_PARAM;
	} else {
		bEnableShowBorder = (bool)param["border"].asBool();
	}
	jsonRsp["resID"] = param["resID"];
	jsonRsp["border"] = param["border"];
	MSP_LOG_INFO << "ShowWindowBorder show window border, bEnableShowBorder:" << bEnableShowBorder;
	videoWindowHelper->setShowWindowBorder(cid, bEnableShowBorder);
	return MSP_SUCCESS;
}

/****************************
* function： 弹窗模式下处理
* 
* ★★★★★ 视频窗口参数和cid绑定 视频窗口资源和cid绑定 userWindowId和cid绑定 ★★★★★
* 
* 【jssdk自主管理视频窗口】：1.首次创建业务视频窗口（视频业务创建成功，业务需求创建视频窗口）: 入参不带userWindowId，userWindowId=业务返回cid； 
* 【用户  自主管理视频窗口】：1.首次创建用户视频窗口（视频业务并未创建，用户创建空闲视频窗口）: 入参不带cid，cid=userWindowId； 
* 【用户  自主管理视频窗口】：2.重复使用用户视频窗口（视频业务创建成功，业务需求使用视频窗口）：入参必须带cid和userWindowId，cid更新为新业务返回cid
* 
* return :  -1：数据有问题；0：首次创建视频窗口 1：发现有视频窗口已经创建，已经更新了cid。
* 
****************************/
int MspServiceWindow::UpdateCreateCid2UserWindowId(int &cid, int &userWindowId, VideoWindowInfo &windowInfo)
{
	bool bUserWindowReUseFlag = false;
	if (0 == userWindowId) {//业务媒体流使用 jssdk创建的自行控制视频窗口
		if (0 == cid) {
			MSP_LOG_INFO << "UpdateCreateCid2UserWindowId both cid and userWindowId value:0";
			return MSP_ERR_INVALID_PARAM;
		}
	}
	else {//业务媒体流使用 用户视频窗口
		if (0 != cid) {//非首次创建用户视频窗口
			std::map<int, int>::iterator itUserWindowId2CidMap = m_UserWindowId2CidMap.find(userWindowId);
			if (itUserWindowId2CidMap != m_UserWindowId2CidMap.end()) {//用户视频窗口已经创建 更新视频窗口绑定的cid
				bUserWindowReUseFlag = true;
			} else {
				MSP_LOG_ERROR << "[UpdateCreateCid2UserWindowId] update cid(" << cid << ") failure, m_UserWindowId2CidMap not find userWindowId:" << userWindowId;
				return MSP_ERR_INVALID_PARAM;
			}
		}
	}
	if (true == bUserWindowReUseFlag) {
		std::map<int, int>::iterator itUserWindowId2CidMap = m_UserWindowId2CidMap.find(userWindowId);
		int oldCid = itUserWindowId2CidMap->second;
		std::map<int, VideoWindowInfo>::iterator itMap = m_Hwnd2WindowInfoMap.begin();
		while (itMap != m_Hwnd2WindowInfoMap.end()) {
			if (oldCid == itMap->second.cid) {//找到指定userWindowId的用户窗口
				//更新：业务cid和视频窗口参数的对应关系
				itMap->second.cid = (int)cid;
				windowInfo = itMap->second;
				//更新：userWindowId和业务cid的对应关系
				itUserWindowId2CidMap->second = cid;
				//更新：cid和VideoWindow的对应关系
				videoWindowHelper->updateCid2VideoWindow(oldCid, cid);
				MSP_LOG_INFO << "[UpdateCreateCid2UserWindowId] m_Hwnd2WindowInfoMap find oldCid:" << oldCid << ", userWindowId:" << userWindowId << ", cid:" << cid << ", windowHandle:" << windowInfo.windowHandle;
				return MSP_SUCCESS;
			}
			itMap++;
		}
		if (itMap == m_Hwnd2WindowInfoMap.end()) {
			MSP_LOG_ERROR << "[UpdateCreateCid2UserWindowId] m_Hwnd2WindowInfoMap not find oldCid:" << oldCid << ", userWindowId:" << userWindowId << ", cid:" << cid << ", windowHandle:" << windowInfo.windowHandle;
			return MSP_ERR_RESOURCE_NOT_EXIST;
		}
	}

	//视频窗口需要创建	
	if (0 != userWindowId) {//首次创建用户窗口
		//绑定：业务cid和视频窗口参数的对应关系，如果是首次创建用户视频窗口，那么业务cid=userWindowId
		cid = userWindowId;
		windowInfo.cid = cid;
	}
	MSP_LOG_INFO << "videoWindowHelper->CreateVideoWindow start, cid:" << cid << ", userWindowId:" << userWindowId;
	INT32 windowHandle = (INT32)videoWindowHelper->CreateVideoWindow(windowInfo);
	MSP_LOG_INFO << "videoWindowHelper->CreateVideoWindow end, cid:" << cid << ", userWindowId:" << userWindowId;
	windowInfo.windowHandle = windowHandle;
	if (windowHandle == 0) {
		MSP_LOG_ERROR << "[UpdateCreateCid2UserWindowId] CreateVideoWindow failure, windowHandle is " << windowInfo.windowHandle;
		return MSP_ERR_INVALID_PARAM;
	}
	videoWindowHelper->setSessionId(windowInfo.cid, sessionId);
	MSP_LOG_INFO << "[UpdateCreateCid2UserWindowId] CreateVideoWindow over, windowHwnd=" << windowHandle << ", windowHwndOri=" << windowInfo.windowHandle;
	if(0 != userWindowId){//首次创建用户窗口
		//保存：userWindowId和业务cid的对应关系 <<<<只针对用户窗口的业务>>>>>>>>>
		m_UserWindowId2CidMap.insert(std::map<int, int>::value_type(userWindowId, userWindowId));
		
	}
	//保存：视频窗口资源和业务cid的对应关系
	m_Hwnd2WindowInfoMap.insert(std::map<int, VideoWindowInfo>::value_type(windowHandle, windowInfo));
	return MSP_SUCCESS;
}

void MspServiceWindow::deleteCid2WindowInfo(int cid)
{
	std::map<int, VideoWindowInfo>::iterator itMap = m_Hwnd2WindowInfoMap.find(cid);
	if (itMap != m_Hwnd2WindowInfoMap.end()) {
		MSP_LOG_INFO << "[deleteCid2WindowInfo] cid:" << itMap->first << ", windowHandler:" << itMap->second.windowHandle;
		m_Hwnd2WindowInfoMap.erase(itMap);
	}
}


void MspServiceWindow::deleteALLCid2WindowInfo()
{
	std::map<int, VideoWindowInfo>::iterator itMap = m_Hwnd2WindowInfoMap.begin();
	if (itMap != m_Hwnd2WindowInfoMap.end()) {
		m_Hwnd2WindowInfoMap.erase(itMap);
		itMap = m_Hwnd2WindowInfoMap.begin();
	}
}


int MspServiceWindow::StopUseUserWindow(Json::Value& param, Json::Value& jsonRsp)
{
	INT32 userWindowId = 0;

	bool bIsUseCidgetWinHandle = true;

	if (param["userWindowId"].empty()) {
		MSP_LOG_ERROR << "[StopUseUserWindow] userWindowId is null";
		return MSP_ERR_INVALID_PARAM;
	}
	userWindowId = param["userWindowId"].asInt();
	MSP_LOG_INFO << "[StopUseUserWindow] Entry, userWindowId=" << userWindowId;
	std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.find(userWindowId);
	if (m_UserWindowId2CidMap.end() != itMap) {//重复使用用户视频窗口
		std::map<int, VideoWindowInfo>::iterator itwinMap = m_Hwnd2WindowInfoMap.begin();
		while (itwinMap != m_Hwnd2WindowInfoMap.end()) {
			if (itMap->second == itwinMap->second.cid) {
				MSP_LOG_INFO << "[StopUseUserWindow] m_Hwnd2WindowInfoMap find windowHandle(" << itwinMap->first << "), update oldcid:" << itMap->second << " to newcid:" << userWindowId;
				videoWindowHelper->updateCid2VideoWindow(itMap->second, userWindowId);
				itwinMap->second.cid = userWindowId;
				itMap->second = userWindowId;
				break;
			}
			itwinMap++;
		}
		if (itwinMap == m_Hwnd2WindowInfoMap.end()) {
			MSP_LOG_WARNING << "[StopUseUserWindow] m_Hwnd2WindowInfoMap not find oldcid:" << itMap->second << " userWindowId:" << userWindowId;
			m_UserWindowId2CidMap.erase(itMap);
			return MSP_ERR_RESOURCE_NOT_EXIST;
		}
	}
	return MSP_SUCCESS;
}

BOOL CALLBACK EnumWindowsProc(HWND hwnd, LPARAM lParam) {
    const int titleSize = 256;
    char windowTitle[titleSize];

    // 获取窗口标题
    GetWindowTextA(hwnd, windowTitle, titleSize);

    // 检查窗口是否可见并且标题不为空
    if (IsWindowVisible(hwnd) && strlen(windowTitle) != 0) {
        // 将标题转换为std::string并添加到vector中
        std::vector<std::string>* titles = reinterpret_cast<std::vector<std::string>*>(lParam);
        titles->push_back(std::string(windowTitle));
        MSP_LOG_INFO << "EnumWindowsProc, window found: " << windowTitle;
    }

    return TRUE;
}

int MspServiceWindow::GetAllWindowName(Json::Value &param, Json::Value &rsp)
{
    // 只需要请求，不需要param
    std::vector<std::string> vecWindowNames;
    EnumWindows(EnumWindowsProc, reinterpret_cast<LPARAM>(&vecWindowNames));
    Json::Value jsonWindowNames(Json::arrayValue);
    for (const std::string& strWindowName: vecWindowNames) {
        jsonWindowNames.append(strWindowName);
    }
    rsp["windowNames"] = jsonWindowNames;
    return MSP_SUCCESS;
}

bool MspServiceWindow::GetCid(Json::Value& root)
{
	INT32 iUserWindowId = 0;
	INT32 cid = 0;
	if (root["param"]["resID"].empty() && root["param"]["cid"].empty()) {//如果使用userWindowId调用接口，先转换为cid
		if (root["param"]["userWindowId"].empty()) {
			MSP_LOG_WARNING << "[GetCid] failure, userWindowId and resID both null.";
			return false;
		}
		iUserWindowId = root["param"]["userWindowId"].asInt();
		std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.find(iUserWindowId);
		if (itMap != m_UserWindowId2CidMap.end()) {
			cid = itMap->second;
			MSP_LOG_INFO << "[GetCid] success, userWindowId:" << iUserWindowId << " get cid:" << cid;
			root["param"]["resID"] = cid;
			root["param"]["cid"] = cid;
		}
		else {
			MSP_LOG_WARNING << "[GetCid] failure, input userWindowId:" << iUserWindowId << " not find the cid.";
		}
	}
	else if (!root["param"]["resID"].empty()) {
		iUserWindowId = root["param"]["resID"].asInt();
		if (2000000001 <= iUserWindowId) {
			std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.find(iUserWindowId);
			if (itMap != m_UserWindowId2CidMap.end()) {
				cid = itMap->second;
				root["param"]["resID"] = cid;
				MSP_LOG_INFO << "[GetCid] success, input resID is userWindowId:" << iUserWindowId << " get cid:" << cid;
			}
		}
	}
	else if (!root["param"]["cid"].empty()) {
		iUserWindowId = root["param"]["cid"].asInt();
		if (2000000001 <= iUserWindowId) {
			std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.find(iUserWindowId);
			if (itMap != m_UserWindowId2CidMap.end()) {
				cid = itMap->second;
				root["param"]["cid"] = cid;
				MSP_LOG_INFO << "[GetCid] success, input cid is userWindowId:" << iUserWindowId << " get cid:" << cid;
			}
		}
	}
	return true;
}