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
#include <QApplication>
#include "util/Singleton.h"
#include "window/VideoWindowMgr.h"
#include "websocket/iListener.h"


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

	void SetWorkMode(Msp_Work_Mode workMode);
	Msp_Work_Mode GetWorkMode();
	void GetCurrBrowerWindowHwnd(int browerType);
	VideoWindowMgr* GetVideoWindowMgr();
	void SetCoverFlag(bool value);
	bool GetCoverFlag();
	bool GetShowBtnFlag();
	std::string GetTitleName();
	void ConverRingVolumeOfConfigFile(int value);
	void SetRingVolume(float value);
    float GetRingVolume();
	long long GetDiskFreeSpaces(std::string filePath);
	// 检查文件 或者目录 mode 权限  返回 0 为成功 , -1 为 失败 mode :  0 检查是否存在 1 写权限 4 读权限 6 读写权限
	int CheckDirRWPermission(const char* filePath, int filePathLen, const int mode);
	// 使 指定目录 所在 驱动器 内存空间满足 sapce
	bool SetDiskFreeSpacesSufficient(const char* filePath, const int spaces);
	std::string GetLatestFileTimeInDirectory(std::string strDir);
public:
	~AppContext();
	//static HANDLE getEvent();
	//static void closeEvent();
	static int ModifyMdcIP(const char* ip, const char* serverDomain);
	static std::string GetMdcIP();
	static void restart();

private:
	AppContext();
	void InitHostsConfig();
	void MediaInit();
	void LoadConfig();

private:
	bool m_bCoverFlag;//浏览器窗口是否被覆盖
	bool m_bBtnFlag;//视频窗口是否添加自定义按键
	std::string m_strTitleName;//浏览器tab项title
	Msp_Work_Mode m_WorkMode;//msp工作模式
	std::unique_ptr<VideoWindowMgr> videoWindowMgr;	
	float ringVolumeF;
};



#endif // !APP_CONTEXT_H
