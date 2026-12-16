/********************************************************************
filename		: 	VideoWindowHelper.h
author			:	caohui
created		    :	2020/10/16
description		:	窗口帮助类
copyright		:	Copyright (C) 2020-2022
history			:	2020/1/1 初始版本
*********************************************************************/
#include "VideoWindowHelper.h"
#include "msp_service_s.h"
#include "AppContext.h"
#include "CommCtrl.h"

VideoWindowHelper::VideoWindowHelper()
{
	connect(this, &VideoWindowHelper::createWindow, AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::onCreateWindow, Qt::BlockingQueuedConnection);
	connect(this, &VideoWindowHelper::signal_ShowOnTop, AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::showOnTopSlot, Qt::BlockingQueuedConnection);
	connect(this, &VideoWindowHelper::setSessionIdSignal, AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::setSessionIdSlot, Qt::BlockingQueuedConnection);
	connect(this, &VideoWindowHelper::getWindowHwndfromCidSignal, AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::getWindowHwndfromCidSlot, Qt::BlockingQueuedConnection);

	connect(this, &VideoWindowHelper::updateWindowPosAndSize, AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::updateWindowPosAndSizeSlot, Qt::QueuedConnection);
	connect(this, &VideoWindowHelper::scrollChangeWindows, AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::scrollChangeWindowsSlot, Qt::QueuedConnection);
	connect(this, &VideoWindowHelper::hideWindows, AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::hideWindowsSlot, Qt::QueuedConnection);
	connect(this, &VideoWindowHelper::recoverWindows, AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::recoverWindowsSlot, Qt::QueuedConnection);
	connect(this, &VideoWindowHelper::setWindowsDragEnableSignal, AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::setWindowsDragEnableSlot, Qt::QueuedConnection);
	connect(this, &VideoWindowHelper::updateCid2VideoWindowSignal, AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::updateCid2VideoWindowSlot, Qt::QueuedConnection);
	connect(this, &VideoWindowHelper::hideWindowSignal, AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::hideWindowSlot, Qt::QueuedConnection);
	connect(this, &VideoWindowHelper::setShowWindowBorderSignal, AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::setShowWindowBorderSlot, Qt::QueuedConnection);
	
}

VideoWindowHelper::~VideoWindowHelper()
{

}

HWND VideoWindowHelper::CreateVideoWindow(const VideoWindowInfo& info)
{
	HWND hwnd = emit createWindow(info.workMode, info.cid, info.x, info.y, info.width, info.height, info.hide, info.enableDrag, info.ishowToolbar, info.buttonIDs, info.createId, info.strReqId);
	return hwnd;
}


VideoWindow* VideoWindowHelper::GetVideoWindow(const VideoWindowInfo& info)
{
	VideoWindow* window = AppContext_T.GetVideoWindowMgr()->GetVideoWindow(info.cid);
	if (window == nullptr) {
		return window;
	}
	return nullptr;
}


void VideoWindowHelper::othersUpdateWindowPosAndSize(int left, int top, int width, int height, UINT cId)
{
	emit updateWindowPosAndSize(left, top, width, height, cId);
}

void VideoWindowHelper::othersScrollChangeWindows(int left, int top, int width, int height, UINT cId)
{
	emit scrollChangeWindows(left, top, width, height, cId);
}

void VideoWindowHelper::othersHideWindows()
{
	emit hideWindows();
}
void VideoWindowHelper::othersRecoverWindows()
{
	emit recoverWindows();
}

void VideoWindowHelper::othersShowOnTop(int cid, bool isTop)
{
	emit signal_ShowOnTop(cid, isTop);
}

void VideoWindowHelper::setWindowsDragEnable(int cid, bool isEnableDrag)
{
	emit setWindowsDragEnableSignal(cid, isEnableDrag);
}

void VideoWindowHelper::updateCid2VideoWindow(int old_cid, int new_cid)
{
	emit updateCid2VideoWindowSignal(old_cid, new_cid);
}

int VideoWindowHelper::getWindowHwndfromCid(int cid)
{
	int windowHwnd = emit getWindowHwndfromCidSignal(cid);
	return windowHwnd;
}

void VideoWindowHelper::hideWindow(int cid)
{
	emit hideWindowSignal(cid);
}

void VideoWindowHelper::setShowWindowBorder(int cid, bool value)
{
	emit setShowWindowBorderSignal(cid, value);
}

void VideoWindowHelper::setSessionId(int cid, int value)
{
	emit setSessionIdSignal(cid, value);
}