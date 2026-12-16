//
// Created by p00451414 on 2019/4/10.
//

#ifndef ESDK_MSP_VIDEOWINDOWHELPER_H
#define ESDK_MSP_VIDEOWINDOWHELPER_H
#define WIN32_LEAN_AND_MEAN
#include <Windows.h>
#include "VideoWindow.h"
#include <string>
#include <map>
#include<QObject>

typedef struct _VideoWindowInfo
{
	std::string name;
	int cid;
	int createId;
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
	std::string strReqId;
}VideoWindowInfo;

class VideoWindowHelper :public QObject
{

	Q_OBJECT //必须包含的宏
public:
	HWND CreateVideoWindow(const VideoWindowInfo&);
	VideoWindow* GetVideoWindow(const VideoWindowInfo&);
	void othersUpdateWindowPosAndSize(int left, int top, int width, int height, UINT cId);
	void othersScrollChangeWindows(int left, int top, int width, int height, UINT cId);
	void othersHideWindows();
	void othersRecoverWindows();
	void othersShowOnTop(int cid, bool isTop);
	void setWindowsDragEnable(int cid, bool isEnableDrag);
	void updateCid2VideoWindow(int old_cid, int new_cid);
	int  getWindowHwndfromCid(int cid);
	void hideWindow(int cid);
	void setShowWindowBorder(int cid, bool value);
	void setSessionId(int cid, int value);

signals: //信号
	HWND createWindow(int, int, int, int, int, int, bool, bool, int, int, int, std::string);
	void signal_ShowOnTop(int, bool);
	void updateWindowPosAndSize(int left, int top, int width, int height, UINT cId);
	void scrollChangeWindows(int left, int top, int width, int height, UINT cId);
	void hideWindows();
	void recoverWindows();
	void setWindowsDragEnableSignal(int cid, bool isEnableDrag);
	void updateCid2VideoWindowSignal(int old_cid, int new_cid);
	int  getWindowHwndfromCidSignal(int cid);
	void hideWindowSignal(int cid);
	void setShowWindowBorderSignal(int cid, bool value);
	void setSessionIdSignal(int cid, int value);

public:
	VideoWindowHelper();
	~VideoWindowHelper();

};


#endif //ESDK_MSP_VIDEOWINDOWHELPER_H
