/********************************************************************
filename		: 	AppContext.h
author			:	caohui
created		    :	2021/09/21
description		:	AppContext
copyright		:	Copyright (C) 2020-2022
history			:	2020/12/31 初始版本
*********************************************************************/
#ifndef APP_CONTEXT_H
#define APP_CONTEXT_H

#include <memory>
#include "common/msp_common_def.h"
#include "util/Singleton.h"
#include "websocket/iListener.h"
//#include "window/VideoWindowMgr.h"

typedef struct _VideoWindowInfo
{
	std::string name;
	int cid;
	int x;
	int y;
	int height;
	int width;
	int xFix;
	int yFix;
	int scrollX;
	int scrollY;
	int workMode;
	int ishowToolbar;
	int buttonIDs;
	int windowHandle;
	bool hide;
	bool enableDrag;
}VideoWindowInfo;

typedef enum _Msp_Work_Mode {
	Work_window_mode = 0,
	Work_follow_mode,
	Work_other_plugins,
	Work_other_mode
}Msp_Work_Mode;

#define AppContext_T	Singleton<AppContext>::GetInstance()
#define MSP_S_EXENAME	"MSP_S.exe"
#define VIDEO_ID_BEGIN	1000000000
#define VIDEO_ID_END	1000000001
#define VALID_CID(CID) (VIDEO_ID_END < CID) || (CID < VIDEO_ID_BEGIN)
#define MOUSE_MOVE_VEDIOWINDOW_INTERVAL 5

class AppContext
{
SINGLETON(AppContext)
public:
	bool CheckIsRunning();
	void Init();
	void Exit();

	int GetLanguage() const;
	void SetWorkMode(Msp_Work_Mode workMode);
	Msp_Work_Mode GetWorkMode();
	void GetCurrBrowerWindowHwnd(int browerType);
	void SetSslEnableFlag(bool value);
	bool GetSslEnableFlag();
	
	void SetRingVolume(float value);
    float GetRingVolume();
public:
	~AppContext();
	static int ModifyMdcIP(const char* ip);
	static std::string GetMdcIP();

private:
	AppContext();
	void InitHostsConfig();
	void MediaInit();
	void LoadConfig();
	void ConverRingVolumeOfConfigFile(int value);

private:
	Msp_Work_Mode m_WorkMode;//msp工作模式
	bool m_sslEnable;//ssl_enable配置的值
	int language;
	float ringVolumeF;	
};



#endif // !APP_CONTEXT_H
