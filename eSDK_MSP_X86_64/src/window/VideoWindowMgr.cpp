/********************************************************************
filename		: 	VideoWindowMgr.h
author			:	zhangfeng
created		    :	2020/1/1
description		:	窗口管理
copyright		:	Copyright (C) 2020-2022
history			:	2020/1/1 初始版本
*********************************************************************/
#include <QApplication>
#include "AppContext.h"
#include "MspSStdafx.h"
#include "msp_service_s.h"
#include "VideoWindowMgr.h"
#include "common/semaphore.h"
#include "boost/thread.hpp"
#include "boost/date_time/posix_time/posix_time.hpp"
#define  HIDESTATUS_RETURN(value)	\
if (TRUE == value){					\
	MSP_LOG_INFO << "the video window is hide status.";	\
	return;							\
}

const char* GetCurrentThreadId() 
{
	std::string threadId = boost::lexical_cast<std::string>(boost::this_thread::get_id());
	return threadId.c_str();
}
VideoWindowMgr::VideoWindowMgr() : parentRect({ 0,0,100,100 })
{
	broswerHwnd = 0;
	scrollOffsetLeft = 0;
	scrollOffsetTop = 0;
	offsetTop = 0;
	offsetLeft = 0;
	winMap.clear();
	hideFlag = FALSE;
	m_iMoveCount = 0;
	m_hOverlookScreenSet.clear();
	m_WorkMode = Work_other_mode;
	m_IdleWinCurId = 0;

	connect(this, &VideoWindowMgr::UpdateWindowPosSignal, this, &VideoWindowMgr::onUpdateWindowPosSlot, Qt::QueuedConnection);
	connect(this, &VideoWindowMgr::setTopWindowPosSignal, this, &VideoWindowMgr::setTopWindowPosSlot, Qt::QueuedConnection);
	connect(this, &VideoWindowMgr::cancelTopWindowPosSignal, this, &VideoWindowMgr::cancelTopWindowPosSlot, Qt::QueuedConnection);
	connect(this, &VideoWindowMgr::deleteMspWindowSignal, this, &VideoWindowMgr::deleteMspWindowSlot, Qt::QueuedConnection);
	connect(this, &VideoWindowMgr::setTopVideoWindowPosSignal, this, &VideoWindowMgr::setTopVideoWindowPosSlot, Qt::QueuedConnection);
	connect(this, &VideoWindowMgr::cancelTopVideoWindowPosSignal, this, &VideoWindowMgr::cancelTopVideoWindowPosSlot, Qt::QueuedConnection);
}

VideoWindowMgr::~VideoWindowMgr()
{
	auto it = winMap.begin();
	if (it != winMap.end()) {
		delete it->second;
		winMap.erase(it);
		it = winMap.begin();
	}

}

void VideoWindowMgr::Init()
{
	connect(AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::UpdateWindowPosSignal, AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::onUpdateWindowPosSlot, Qt::QueuedConnection);
	connect(AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::setTopWindowPosSignal, AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::setTopWindowPosSlot, Qt::QueuedConnection);
	connect(AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::cancelTopWindowPosSignal, AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::cancelTopWindowPosSlot, Qt::QueuedConnection);
	connect(AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::deleteMspWindowSignal, AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::deleteMspWindowSlot, Qt::QueuedConnection);
	connect(AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::setTopVideoWindowPosSignal, AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::setTopVideoWindowPosSlot, Qt::QueuedConnection);
	connect(AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::cancelTopVideoWindowPosSignal, AppContext_T.GetVideoWindowMgr(), &VideoWindowMgr::cancelTopVideoWindowPosSlot, Qt::QueuedConnection);
}

void VideoWindowMgr::UpdateParentHwnd(int browerType)
{
	HWND hWnd = GetDesktopWindow();        //得到桌面窗口
	hWnd = GetWindow(hWnd, GW_CHILD);        //得到屏幕上第一个子窗口
	std::string browerWindowName;
	std::string browerTitleName = "CloudICP";
	switch (browerType) {// 1:Chrome/Edge 2:IE 3:Firefox
	case 1:
		browerWindowName = "Chrome_WidgetWin_1";
		MSP_LOG_INFO << "this brower is Chrome" ;//<< std::endl;;;
		break;
	case 2:
		browerWindowName = "TabThumbnailWindow";
		offsetTop += 85;
		break;
	case 3:
		browerWindowName = "MozillaWindowClass1";
		offsetTop += 120;
		MSP_LOG_INFO << "this brower is Firefox" ;//<< std::endl;;;
		break;
	default:
		MSP_LOG_INFO << "this brower type is not support" ;//<< std::endl;;;
	}
	char s[200] = { 0 };
	int num = 1;
	int getBrowerWindowFlag = FALSE;
	int getTaskBarExtendWindowFlag = FALSE;
	int getTaskListWindowFlag = FALSE;
	int getForegroundStagWindowFlag = FALSE;
	RECT out_rect;
	while (hWnd != NULL)                    //循环得到所有的子窗口
	{
		if (GetParent(hWnd) == NULL) {
			int len = GetWindowTextLength(hWnd) + 1;
			TCHAR cName[MAX_PATH];
			GetWindowText(hWnd, cName, len);
			std::string stxt = cName;
			TCHAR cName1[MAX_PATH];
			GetClassName(hWnd, cName1, _countof(cName));
			std::string stxt1 = cName1;
			GetWindowRect(hWnd, &out_rect);
			if ((getBrowerWindowFlag == FALSE) && (stxt1.find(browerWindowName.c_str()) != stxt1.npos) && (stxt.find(browerTitleName.c_str()) != stxt.npos)) {
				MSP_LOG_INFO << "[UpdateParentHwnd] brower hwnd:" << hWnd << " ttile:" << stxt ;//<< std::endl;;
				HWND hWnd1 = FindWindowEx(hWnd, NULL, NULL, NULL);//"index - Google Chrome"
				len = GetWindowTextLength(hWnd1) + 1;
				GetWindowText(hWnd1, cName, len);
				stxt = cName;
				MSP_LOG_INFO << "[UpdateParentHwnd] child hwnd:" << hWnd1 << " ttile:" << stxt ;//<< std::endl;;
				childHwnd = hWnd1;
				broswerHwnd = hWnd;
				getBrowerWindowFlag = TRUE;
			}
			else if ((getTaskBarExtendWindowFlag == FALSE) && stxt1 == "Shell_SecondaryTrayWnd") {
				m_hOverlookScreenSet.insert(hWnd);
				getTaskBarExtendWindowFlag = TRUE;
			}
			else if ((getTaskListWindowFlag == FALSE) && stxt1 == "TaskListThumbnailWnd") {
				m_hOverlookScreenSet.insert(hWnd);
				getTaskListWindowFlag = TRUE;
			}
			else if ((getForegroundStagWindowFlag == FALSE) && stxt1 == "ForegroundStaging") {
				m_hForegroundStagHwndSet.insert(hWnd);
			}
		}
		hWnd = GetNextWindow(hWnd, GW_HWNDNEXT);
	}
	
}

HWND VideoWindowMgr::GetChildHwnd()
{
	return childHwnd;
}

HWND VideoWindowMgr::GetBroswerHwnd()
{
	return broswerHwnd;
}

void VideoWindowMgr::setWindowOffset(int left, int top)
{
	offsetLeft = left;
	offsetTop = top;
}

void VideoWindowMgr::othersUpdateWindowPos()
{
	emit UpdateWindowPosSignal();
}

void VideoWindowMgr::othersUpdateWindowPosSmooth()
{
	if (++m_iMoveCount % MOUSE_MOVE_VEDIOWINDOW_INTERVAL == 0) {
		m_iMoveCount = 0;
		emit UpdateWindowPosSignal();
	}
}

//浏览器窗口移动调整video窗口位置
void VideoWindowMgr::UpdateWindowPos()
{
	HIDESTATUS_RETURN(hideFlag);
	RECT out_rect = { 100,200,1100,900 };
	//GetWindowRect(childHwnd, &out_rect);
	out_rect.top += offsetTop;
	auto it = winMap.begin();
	while (it != winMap.end()) {
		if (true == it->second->divHasShowArea()) {
			HWND hWnd = it->second->getMainHwnd();
			SetWindowPos(hWnd, HWND_TOPMOST, out_rect.left + it->second->getLeft() - scrollOffsetLeft + it->second->leftHide,
				out_rect.top + it->second->getTop() - scrollOffsetTop + it->second->topHide, 0, 0, SWP_NOSIZE | SWP_NOREDRAW | SWP_SHOWWINDOW);
		}
		++it;
	}
}

void VideoWindowMgr::onUpdateWindowPosSlot()
{
	UpdateWindowPos();
}

void VideoWindowMgr::othersSetTopWindowPos()
{
	emit setTopWindowPosSignal();
}

void VideoWindowMgr::setTopWindowPos()
{
	HIDESTATUS_RETURN(hideFlag);
	auto it = winMap.begin();
	int iRet;
	RECT out_rect;
	GetWindowRect(childHwnd, &out_rect);
	while (it != winMap.end()) {
		if (true == it->second->divHasShowArea()) {
			HWND hWnd = it->second->getMainHwnd();
			if (it->second->isHidden()) {
				it->second->show();
			}
			//SetWindowPos(hWnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE | SWP_SHOWWINDOW | SWP_FRAMECHANGED);// | SWP_NOREDRAW
			SetWindowPos(hWnd, HWND_TOPMOST, out_rect.left + it->second->getLeft() - scrollOffsetLeft + it->second->leftHide,
				out_rect.top + it->second->getTop() - scrollOffsetTop + it->second->topHide, 0, 0, SWP_NOSIZE | SWP_NOREDRAW | SWP_SHOWWINDOW);
			//it->second->showScreenBtn();
		}
		++it;
	}
}

void VideoWindowMgr::setTopWindowPosSlot()
{
	MSP_LOG_INFO << "[setTopWindowPosSlot] currentThread:" << GetCurrentThreadId();//std::endl;
	setTopWindowPos();
}

void VideoWindowMgr::othersCancelTopWindowPos()
{
	emit cancelTopWindowPosSignal();
}

void VideoWindowMgr::cancelTopWindowPos()
{
	HIDESTATUS_RETURN(hideFlag);
	auto it = winMap.begin();
	int iRet;
	RECT out_rect;
	GetWindowRect(childHwnd, &out_rect);
	while (it != winMap.end()) {
		HWND hWnd = it->second->getMainHwnd();
		SetWindowPos(hWnd, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE );//| SWP_HIDEWINDOW
		++it;
	}
}

void VideoWindowMgr::cancelTopWindowPosSlot()
{
	MSP_LOG_INFO << "[cancelTopWindowPosSlot] currentThread:" << GetCurrentThreadId();//std::endl;
	cancelTopWindowPos();
}

//接收浏览器上div新的偏移和大小
void VideoWindowMgr::UpdateWindowPosAndSize(const RECT& rect, UINT cId) {
	HIDESTATUS_RETURN(hideFlag);
	RECT out_rect;
	int iRet;
	GetWindowRect(childHwnd, &out_rect);
	auto it = winMap.find(cId);
	if (it != winMap.end()) {
		it->second->moveVideoWindowXYWH(rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top);
	} else {
		MSP_LOG_WARNING << "UpdateWindowPosAndSize not find cid=" << cId;
	}
}

VideoWindow* VideoWindowMgr::GetVideoWindow(int cid)
{
	auto it = winMap.find(cid);
	if (it == winMap.end()) {
		MSP_LOG_ERROR << "GetVideoWindow failed :" << cid ;
	}
	return it->second;
}

void VideoWindowMgr::showOnTopSlot(int cid, bool isTop)
{
	MSP_LOG_INFO << "[showOnTopSlot] isTop:" << isTop << ", cID:" << cid ;//<< std::endl;;
	auto it = winMap.find(cid);
	if (it == winMap.end()) {
		MSP_LOG_ERROR << "showOnTopSlot failed :" << cid;
		return;
	}
	it->second->showOnTop(isTop);
}

void VideoWindowMgr::hideWindows() {
	auto it = winMap.begin();
	while (it != winMap.end()) {
		it->second->setVideoWindowFlag(SCREEN_HIDE);
		it->second->hide();
		++it;
	}
	hideFlag = TRUE;
}

void VideoWindowMgr::hideWindowsSlot() {
	MSP_LOG_INFO << "[hideWindowsSlot] currentThread:" << GetCurrentThreadId() ;//<< std::endl;;
	hideWindows();
}

void VideoWindowMgr::scrollChangeWindowsSlot(int left, int top, int width, int height, UINT cId)
{
	RECT wRect;
	wRect.left = left;
	wRect.top = top;
	wRect.right = left + width;
	wRect.bottom = top + height;
	scrollChangeWindows(wRect,cId);
}

//浏览器滚轮滑动调整video窗口位置,rect.left滚轮横轴坐标,rect.top滚轮纵轴坐标
void VideoWindowMgr::scrollChangeWindows(const RECT& rect, UINT cId) {
	HIDESTATUS_RETURN(hideFlag);
	RECT out_rect;
	GetWindowRect(childHwnd, &out_rect);
	scrollOffsetLeft = rect.left;
	scrollOffsetTop = rect.top;
	HWND hWnd;
	auto it = winMap.begin();
	while (it != winMap.end()) {
		int iRet = it->second->checkPostionStyle(scrollOffsetLeft, scrollOffsetTop, out_rect.right - out_rect.left, out_rect.bottom - out_rect.top);
		hWnd = it->second->getMainHwnd();
		if (0 < iRet) {
			SetWindowPos(hWnd, HWND_TOPMOST, out_rect.left + it->second->getLeft() - scrollOffsetLeft + it->second->leftHide, out_rect.top + offsetTop + it->second->getTop() - scrollOffsetTop + it->second->topHide, 0, 0, SWP_NOSIZE);
		}
		it++;
	}
}

void VideoWindowMgr::recoverWindows() {
	auto it = winMap.begin();
	while (it != winMap.end()) {
		if (true == it->second->divHasShowArea()) {
			if (VALID_CID(it->first)) {
				it->second->setVideoWindowFlag(SCREEN_SHOW);
				it->second->showNormal();
			}
		}
		++it;
	}
	hideFlag = FALSE;
	UpdateWindowPos();
}

void VideoWindowMgr::recoverWindowsSlot() {
	if (FALSE == hideFlag) {
		MSP_LOG_INFO << "[recoverWindowsSlot] current video showType is normal !" ;//<< std::endl;;
		return;
	}
	MSP_LOG_INFO << "[recoverWindowsSlot] current video showType is hide, currentThread:" << GetCurrentThreadId() ;//<< std::endl;;
	recoverWindows();
}

void VideoWindowMgr::maxWindow(int cid) {

	auto it = winMap.begin();
	while (it != winMap.end()) {
		int iCid = it->first;
		if (cid == iCid) {
			MSP_LOG_INFO << "maxWindow cid=" << cid ;//<< std::endl;;
			it->second->showMaximized();
			break;
		}
		++it;
	}
}

void VideoWindowMgr::updateWindowPosAndSizeSlot(int left, int top, int width, int height, UINT cId)
{
	MSP_LOG_INFO << "[updateWindowPosAndSizeSlot] currentThread:" << GetCurrentThreadId() << ", cID:" << cId;//std::endl;
	RECT wRect;
	wRect.left = left;
	wRect.top = top;
	wRect.right = left + width;
	wRect.bottom = top + height;
	UpdateWindowPosAndSize(wRect, cId);
}

HWND VideoWindowMgr::onCreateWindow(int workMode,int cid, int posX, int posY, int width, int height, bool bHide, bool bEnableDrag, int ishowToolbar, int buttonIDs)
{
	std::map<long long, VideoWindow*>::iterator itMap = winMap.find(cid);
	if (itMap != winMap.end()) {
		MSP_LOG_ERROR << "onCreateWindow failure, the cid(" << cid << ") existed in winMap.";
		return 0;
	}
	m_WorkMode = workMode;
	MSP_LOG_INFO << "[onCreateWindow] " << ", cid:" << cid << ", posX:" << posX << ", posY:" << posY << ", width:" << width << ", height:" << height
		<< ", bHide:" << bHide << ", bEnableDrag:" << bEnableDrag << ",currentThread:" << GetCurrentThreadId() ;//<< std::endl;;
	VideoWindow* window = NULL;
	if (NULL == window) {
		window = new VideoWindow(workMode, cid, width, height, bHide, bEnableDrag, ishowToolbar, buttonIDs);
		//设置视频窗口背景
		QPalette pal(window->palette());
		QPixmap pix("CameraBlack.BMP");
		pal.setBrush(QPalette::Background, QBrush(pix.scaled(window->size(), Qt::IgnoreAspectRatio, Qt::SmoothTransformation)));
		window->setPalette(pal);

		window->InitIconBtn();
		window->moveVideoWindowXYWH(posX, posY, width, height);
		if (!bHide) {
			window->showOnTop(true);
		} else {
			window->hideWindow();
		}
		connect(window, &VideoWindow::closeWindow, this, &VideoWindowMgr::onCloseWindow, Qt::QueuedConnection);
	}

	RECT out_rect;
	HWND hWnd = window->getMainHwnd();
	winMap.insert({ cid, window });
	MSP_LOG_INFO << "[onCreateWindow] mainHwnd:" << hWnd << ", videoHwnd:" << window->getVideoHwnd() << ", winMap.insert(" << cid << "," << window << ").size:" << winMap.size();//<< std::endl;
	return window->getVideoHwnd();
}

void VideoWindowMgr::othersDeleteMspWindow(int cid)
{
	emit deleteMspWindowSignal(cid);
}

void VideoWindowMgr::deleteMspWindowSlot(int cid)
{
	MSP_LOG_INFO << "[deleteMspWindowSlot] currentThread:" << GetCurrentThreadId() << ", cID:" << cid;//std::endl;
	deleteMspWindow(cid);
}

void VideoWindowMgr::deleteMspWindow(int cid)
{
	auto it = winMap.begin();
	while (it != winMap.end()) {
		VideoWindow* pVideoWindow = it->second;
		int iCid = it->first;
		if (cid == iCid) {
			MSP_LOG_INFO << "deleteMspWindow cid=" << cid ;//<< std::endl;;;
			pVideoWindow->setCloseFlag();
			pVideoWindow->close();
			winMap.erase(it);
			break;
		}
		if (-1 == cid) {
			MSP_LOG_INFO << "deleteMspWindow cid=" << it->first ;//<< std::endl;;;
			while (winMap.end() != it) {
				if (0 < it->first) {
					pVideoWindow = it->second;
					pVideoWindow->setCloseFlag();
					it->second->close(); 
					winMap.erase(it);
					it = winMap.begin();
					continue;
				}
				it++;
			}
			break;
		}
		++it;
	}
}

void VideoWindowMgr::onCloseWindow(int cid, void *pVideoWindow)
{
	Sleep(100);
	if (nullptr != pVideoWindow) {
		delete (VideoWindow*)pVideoWindow;
	}
	MSP_LOG_INFO << "[onCloseWindow] currentThread:" << GetCurrentThreadId() << ", cID:" << cid;//<< std::endl;;
}


void VideoWindowMgr::setTopVideoWindowPos(int cid)
{
	emit setTopVideoWindowPosSignal(cid);
}

void VideoWindowMgr::cancelTopVideoWindowPos(int cid)
{
	emit cancelTopVideoWindowPosSignal(cid);
}

void VideoWindowMgr::setTopVideoWindowPosSlot(int cid)
{
	RECT out_rect;
	GetWindowRect(childHwnd, &out_rect);
	auto it = winMap.find(cid);
	if (it != winMap.end()) {
		HWND hWnd = it->second->getMainHwnd();
		if (it->second->isHidden()) {
			std::cout << "[setTopVideoWindowPosSlot] show() cID:" << cid << std::endl;
			it->second->show();
		}
		SetWindowPos(hWnd, HWND_TOPMOST, out_rect.left + it->second->getLeft() - scrollOffsetLeft + it->second->leftHide,
			out_rect.top + it->second->getTop() - scrollOffsetTop + it->second->topHide, 0, 0, SWP_NOSIZE | SWP_NOREDRAW | SWP_SHOWWINDOW);
	}
}

void VideoWindowMgr::cancelTopVideoWindowPosSlot(int cid)
{
	auto it = winMap.find(cid);
	if (it != winMap.end()) {
		HWND hWnd = it->second->getMainHwnd();
		SetWindowPos(hWnd, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE);//| SWP_HIDEWINDOW
	}
}

void VideoWindowMgr::setWindowsDragEnableSlot(int cid, bool isEnableDrag)
{
	auto it = winMap.find(cid);
	if (it != winMap.end()) {
		it->second->setWindowIsEnableDrag(isEnableDrag);
	}
}

void VideoWindowMgr::updateCid2VideoWindowSlot(int old_cid, int new_cid)
{
	auto it = winMap.find(old_cid);
	if (it != winMap.end()) {
		VideoWindow* pVideoWindow = it->second;
		pVideoWindow->updateVideoCid(new_cid);
		winMap.erase(it);
		winMap.insert(std::map<long long, VideoWindow*>::value_type(new_cid, pVideoWindow));
	}
	else {
		MSP_LOG_ERROR << "[updateCid2VideoWindowSlot] failure, the winMap not have old_cid:" << old_cid;//<< std::endl;;
	}
}

int VideoWindowMgr::getWindowHwndfromCidSlot(int cid)
{
	int iWindowHwnd = 0;
	auto it = winMap.find(cid);
	if (it != winMap.end()) {
		VideoWindow* pVideoWindow = it->second;
		iWindowHwnd = (int)pVideoWindow->getMainHwnd();
	}
	else {
		MSP_LOG_ERROR << "[getWindowHwndfromCidSlot] failure, the winMap not have cid:" << cid;//<< std::endl;;
	}
	return iWindowHwnd;
}

void VideoWindowMgr::hideWindowSlot(int cid)
{
	auto it = winMap.find(cid);
	if (it != winMap.end()) {
		it->second->hideWindow();
	} else {
		MSP_LOG_ERROR << "[hideWindowSlot] failure, the winMap not have cid:" << cid;//<< std::endl;;
	}
}

void VideoWindowMgr::setShowWindowBorderSlot(int cid, bool value)
{
	auto it = winMap.find(cid);
	if (it != winMap.end()) {
		it->second->setShowWindowBorder(value);
	} else {
		MSP_LOG_ERROR << "[setShowWindowBorderSlot] failure, the winMap not have cid:" << cid;//<< std::endl;;
	}
}

void VideoWindowMgr::setSessionIdSlot(int cid, int sessionId)
{
	auto it = winMap.find(cid);
	if (it != winMap.end()) {
		it->second->setSessionId(sessionId);
	}
	else {
		MSP_LOG_ERROR << "[setSessionIdSlot] failure, the winMap not have cid:" << cid;//<< std::endl;;
	}
}

VideoWindow* VideoWindowMgr::getIdleWin(int cid)
{
	auto it = winMap.find(cid);
	if (it != winMap.end()) {
		return it->second;
	}
	it = winMap.begin();
	while (it != winMap.end()) {
		if (0 > it->first) {
			VideoWindow* pVideoWindow = it->second;
			winMap.erase(it);
			return pVideoWindow;
		}
		it++;
	}
	return NULL;
}

int VideoWindowMgr::getCurIdleWinId(int curid)
{
	m_IdleWinCurId--;
	if (-1000 == m_IdleWinCurId) {
		m_IdleWinCurId = -1;
	}
	if (curid == m_IdleWinCurId) {
		return -1;
	}
	auto it = winMap.find(m_IdleWinCurId);
	if (it == winMap.end()) {
		return m_IdleWinCurId;
	}
	else {
		return getCurIdleWinId(curid);
	}
}