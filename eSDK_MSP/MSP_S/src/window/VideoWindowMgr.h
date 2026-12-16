/********************************************************************
filename		: 	VideoWindowMgr.h
author			:	zhangfeng
created		    :	2020/1/1
description		:	窗口管理
copyright		:	Copyright (C) 2020-2022
history			:	2020/1/1 初始版本
*********************************************************************/
#ifndef VIDEO_WINDOW_MGR_H
#define VIDEO_WINDOW_MGR_H

#define WIN32_LEAN_AND_MEAN
#include "MspSStdafx.h"
#include <Windows.h>
#include "VideoWindow.h"
#include <string>
#include <map>
#include <set>
#include <QObject>


class VideoWindowMgr :public QObject
{
	Q_OBJECT //必须包含的宏
public:
	VideoWindowMgr();
	~VideoWindowMgr();

	void UpdateParentHwnd(int browerType); 
	void Init();

	HWND GetChildHwnd();

	HWND GetBroswerHwnd();

	void deleteMspWindow(int cid);

	void setWindowOffset(int left, int top);

	void UpdateWindowPosAndSize(const RECT& rect, UINT cId);

	void UpdateWindowPos();
	void maxWindow(int cid);
	void hideWindows();
	void recoverWindows();
	void scrollChangeWindows(const RECT& rect, UINT cId);

	void cancelTopWindowPos();
	void setTopWindowPos();

	void othersSetTopWindowPos();
	void othersUpdateWindowPos();
	void othersUpdateWindowPosSmooth();
	void othersCancelTopWindowPos();
	void othersDeleteMspWindow(int cid);
	void setTopVideoWindowPos(int cid);
	void cancelTopVideoWindowPos(int cid);

	VideoWindow* GetVideoWindow(int cid);
	VideoWindow* getIdleWin(int cid);
	int getCurIdleWinId(int curid);

signals:
	void updateVideoWindow();
	void UpdateWindowPosSignal();
	void setTopWindowPosSignal();
	void cancelTopWindowPosSignal();
	void deleteMspWindowSignal(int cid);
	void setTopVideoWindowPosSignal(int cid);
	void cancelTopVideoWindowPosSignal(int cid);
	void hideWindowSignal(int cid);
	void setShowWindowBorderSignal(int cid, bool value);

public slots:
	HWND onCreateWindow(int workMode, int cid, int posX, int posY,int width,int height, bool bHide, bool bEnableDrag, int ishowToolbar, int buttonIDs, int createId, std::string strReqId = "");
	void showOnTopSlot(int cid, bool isTop);
	void onCloseWindow(int cid, void* pVideoWindow);
	void onUpdateWindowPosSlot();
	void setTopWindowPosSlot();
	void cancelTopWindowPosSlot();
	void updateWindowPosAndSizeSlot(int left, int top, int width, int height, UINT cId);
	void scrollChangeWindowsSlot(int left, int top, int width, int height, UINT cId);
	void hideWindowsSlot();
	void recoverWindowsSlot();
	void deleteMspWindowSlot(int cid);
	void setTopVideoWindowPosSlot(int cid);
	void cancelTopVideoWindowPosSlot(int cid);
	void setWindowsDragEnableSlot(int cid, bool isEnableDrag);
	void updateCid2VideoWindowSlot(int old_cid, int new_cid);
	int  getWindowHwndfromCidSlot(int cid);
	void hideWindowSlot(int cid);
	void setShowWindowBorderSlot(int cid, bool value);
	void setSessionIdSlot(int cid, int sessionId);
public:
	

private:
	int m_iMoveCount;
	int offsetLeft;		//video 窗口相对于浏览器工作窗口的 left
	int offsetTop;		//video 窗口相对于浏览器工作窗口的 top
	int scrollOffsetLeft;	//浏览器水平滚轮向右滚动距离
	int scrollOffsetTop;	//浏览器垂直滚轮向下滚动距离
	int hideFlag;			//浏览器窗口是否最小化或选项切换了
	bool b_TopOrNottopFlag;	//浏览器窗口是否为顶部活动窗口，1：是，0：不是
	int m_WorkMode;			//工作模式
	int m_IdleWinCurId;		//空闲窗口当前id

	std::map<long long, VideoWindow*> winMap;
	std::set<HWND> m_hOverlookScreenSet;
	std::set<HWND> m_hForegroundStagHwndSet;
	HWND broswerHwnd;
	HWND childHwnd;	//浏览器工作窗口句柄
	RECT parentRect;//浏览器工作窗口位置、大小

	Mutex msgDispatcherMutex;
};

#endif // !VIDEO_WINDOW_MGR_H
