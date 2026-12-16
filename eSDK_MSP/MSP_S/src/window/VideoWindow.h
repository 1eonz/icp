/********************************************************************
filename		: 	VideoWindow.h
author			:	caohui
created		    :	2020/10/17
description		:	视频窗口
copyright		:	Copyright (C) 2020-2022
history			:	2020/1/1 初始版本
*********************************************************************/

#ifndef ESDK_MSP_VIDEOWINDOW_H
#define ESDK_MSP_VIDEOWINDOW_H

#include <QSize>
#include <QFrame>
#include <QMutex>
#include <QWidget>
#include <QCloseEvent>
#include <QPushButton>
#include <QHBoxLayout>
//#include "mq/guievtnotifier.h"
#include "video/vplaywindow.h"
#include "video/vtoolpanel.h"
#include "video/videoinfo.h"

#define WIN32_LEAN_AND_MEAN
#include <Windows.h>
#include <set>

#define BUTTON_SMALL            24
#define BUTTON_LARGE            30
enum VIDEO_SCREEN_TYPE
{
	NORMAL_SCREEN,
	FULL_SCREEN,
	MINI_SCREEN
};
enum BROWSER_SET_VIDEO_SCREEN_TYPE
{
	SCREEN_SHOW = 0,
	SCREEN_HIDE,
	SCREEN_HIDED
};
class ScreenButton;
class SnapShotWindow;
class VideoWindow : public QWidget
{
	Q_OBJECT
public:
	explicit VideoWindow(int workMode, int id, int width, int height, bool bHide, bool bEnableDrag, int ishowToolbar, int buttonIDs, int createId, std::string strReqId = "", QWidget* parent = nullptr);

	~VideoWindow();

	void updateVideoCid(int cid);
	HWND getMainHwnd();
	HWND getVideoHwnd();
	QWidget* getVideoQWidget();
	void InitIconBtn();
	void setCloseFlag();
	void hideWindow();
	void recoverWindow();
	void showScreenBtn();
	void setSessionId(int value);
	void moveVideoWindowXYWH(int posX, int posY, int width, int height);
	void setBrowserAndForegroundHwndAndOverlookHwnds(HWND hwnd, std::set<HWND> hForegroundStagHwndSet, std::set<HWND> hOverLookHwndSet);
	void setVideoWindowFlag(BROWSER_SET_VIDEO_SCREEN_TYPE value);
	void setVideoWindowSize(RECT rect);
	void setFirstCoverBrowserFlag(bool value);
	void setFirstCutinBrowserFlag(bool value);
	void setShowWindowBorder(bool value);//窗口创建后，动态设置标题栏、工具栏边框是否允许显示， true：允许 false：不允许
	int checkPostionStyle(int scrollOffsetLeft, int scrollOffsetTop, int browerWidth = -1, int browerHeight = -1);//
	LONG getLeft();
	LONG getTop();
	LONG getWidth();
	LONG getHeight();
	UINT getPostionStyle();
	bool getVideoHideFlag();
	bool getFirstCoverBrowserFlag();
	bool getFirstCutinBrowserFlag();
	bool divHasShowArea();
	int getWorkMode();
	std::set<HWND> getOverlookHwndSet();
	std::set<HWND> gethForegroundStagHwndSet();
	void setVideoTitleName();
	void showOnTop(bool isTop);
	void setWindowIsEnableDrag(bool value);
	void setClose();
	int getDiskFreeSpaces(std::string recFile);

	int topHide;	//顶部需要隐藏高度
	int leftHide;	//左侧需要隐藏宽度
	std::set<HWND> m_hOverLookHwndSet;
signals:
	void showWindow();
	void closeWindow(int, void*);

public slots:
	void ChangeVideoWindow();
	void ScreenCloseVideoWindow();
	void setHideFlagSlot();
	void slot_Snapshot();
	void slot_StartRec();
	void slot_StopRec();
	void slot_RecorderStaPlay();
	void slot_Close();
	void slot_EnsureSnapshot();
	void slot_CancelSnapshot();
	void slot_StartRegionZoomIn();
	void slot_StopRegionZoomIn();
	void slot_RegionZoomInUpdate();
	void slot_ShowVideoInfo();
	void slot_MinVideoWindow();
	void slot_MaxVideoWindow();
	void slot_sendMouseClickEventMsg();
	void slot_sendMouseDblclickEventMsg();
	void slot_RotateClockWise();
	void slot_CounterClockWise();
protected:
	bool event(QEvent* event);
	void closeEvent(QCloseEvent* event);
	bool eventFilter(QObject* watched, QEvent* event);
	void onUpdateVideoWindow(int width, int height);
	void refreshWindowBackground();

	//初始化准备UI控件
	void prepareUI();

	void prepareSlots();

	void initVar();

	void prepareStyle();

private:
	void handle_StartRegionZoomIn(float  xPer, float  yPer, float widthPer, float heightPer);

	enum QMsp_Work_Mode {
		QWork_window_mode = 0,
		QWork_follow_mode,
		QWork_other_plugins,
		QWork_other_mode
	};

	int _id;
	std::string m_strReqId;
	int m_SessionId;//与jssdk连接的websocket会话id
	int m_userWindowId;//第一次创建窗口的_id
	int m_createId;//重复视频监控业务中，首次监控摄像头返回的业务cid
	HWND m_BrowserHwnd;
	std::set<HWND> m_hForegroundStagHwndSet;
	QString m_imagePath;
	VIDEO_SCREEN_TYPE videoScreenType, m_videoScreenCloseType, m_screenMiniType;
	QWidget* m_pVideoWindow;
	QLabel* m_pVideoWindowUp;
	QPushButton* m_screenBtn;
	QPushButton* m_screenCloseBtn;
	QHBoxLayout* mainLayout;
	BROWSER_SET_VIDEO_SCREEN_TYPE m_BrowserSetHidedFlag;
	RECT m_rect;//窗口相对于浏览器工作区域的位置、窗口大小
	LONG m_width;//窗口宽
	LONG m_height;//窗口长
	LONG m_momentWidth;//当前窗口宽
	LONG m_momentHeight;//当前窗口长
	UINT m_postionStyle;//bit0————1：左侧有效出界 bit1——1：右侧有效出界 bit2——1顶部有效出界 bit3——1：底部有效出界 
						//bit4————1：左侧无效出界 bit5——1：右侧无效出界 bit6——1顶部无效出界 bit7——1：底部无效出界 
	bool m_bFirstCoverBrowserFlag;
	bool m_bFirstCutinBrowserFlag;
	bool m_bHasShowArea;	//true:浏览器中div有显示区域； false:浏览器中div没有显示区域
	bool m_bCloseFlag;		//是否需要通知jssdk退出视频业务	false:需要 true:不需要
	bool m_bHide;			//视频窗口是否隐藏 	true:需要 false:不需要
	bool m_bEnableDrag;		//视频窗口是否支持拖动，false:不支持 true:支持(默认支持)
	int  m_Zorder;			//视频窗口z次序 	0:底层	1:普通层		2:最顶层
	bool m_bLastCloseZoomIn;
	QMutex FirstCoverFlaglock;    //互斥锁
	QMutex FirstCutinFlaglock;
	QSize curWindowResize;
	QMsp_Work_Mode m_WorkMode;

	enum tagCursorCtrlStyle
	{
		eCursorNormal = 0,    // 普通鼠标
		eCursorHor,           // 水平拉伸
		eCursorVer,           // 垂直拉伸
		eCursorHorVer         // 水平和垂直拉伸
	};
	enum {
		nodir,
		top = 0x01,
		bottom = 0x02,
		left = 0x04,
		right = 0x08,
		topLeft = 0x01 | 0x04,
		topRight = 0x01 | 0x08,
		bottomLeft = 0x02 | 0x04,
		bottomRight = 0x02 | 0x08
	} resizeDir;

	// custom title bar
	void mousePressEvent(QMouseEvent* event);
	void mouseReleaseEvent(QMouseEvent* event);
	void mouseMoveEvent(QMouseEvent* event);
	int setCursorStyle(const QPoint& curPoint);    // 当前位置设置鼠标样式

	QPoint m_MouseLastPressPos;    // 记录鼠标点击按下位置
	QPoint m_MousePressPos;    // 鼠标点击位置，会随鼠标移动而改变
	QPoint m_MouseMovePos;     // 鼠标移动位置
	bool   m_bMousePressed;    // 鼠标是否按下
	int    m_nMouseResize;     // 鼠标设置大小
	bool   m_bMouseResizePressed;  // 设置大小的按下
	QPoint m_ResizePressPos;   // 设置大小鼠标按下的点
	bool   m_dblcheckFlag;     // 鼠标触发双击事件

	QGridLayout* gridlayout;                     //网格布局
	CCustomBackgroundWidget* m_pVideoBackground;                     //video操作
	CCustomBackgroundWidget* m_pVideoSelectBackground;               //选择的好的背景
	CCustomBackgroundWidget* m_pVideoTitleBackground;                //标题栏背景
	QLabel* m_pTitle;                               //标题
	QLabel* m_pRecorderStatus;                      //录制状态
	QPushButton* m_pBtnMinimize;                        //窗口最小化
	QPushButton* m_pBtnMaximize;                        //窗口最大化
	QPushButton* m_pBtnVideoInfo;                        //视屏信息
	bool		m_IsShowVideoInfo;						 //是否显示视频信息窗口
	QPushButton* m_pBtnCloseVideo;                       //挂断视频
	QPushButton* m_pBtnOtherSetting;                     //其他设置按钮
	CCustomBackgroundWidget* m_pPtzSetting;                          //其他设置界面
	VideoInformation* m_pVideoInfo;
	QTimer* m_pTimerRecorderStaPlay;			//录制图标闪动时间计时器
	VToolPanel* m_pVtoolPanel;					//副边框，底边工具栏
	SnapShotWindow* m_pSnapShotWindow;			//截图展示窗口
	VRegionZoomInWindow* m_pZoomInWindow;		//区域放大展示小窗口
	bool	m_bPanelVisibleFlag;				//标题栏、工具栏边框是否已经显示
	bool	m_bZoomInStartFlag;					//是否启动区域放大
	QTimer* m_pTimerZoomInRegionStaPlay;		//区域放大，小窗口播放刷新计时器
	QTimer* m_pclickJudgeTimer;					//单击事件监测定时器
	QTimer* m_pdblclickJudgeTimer;				//双击事件监测定时器
	QSize	m_ZoomInRegionSize;					//视频放大区域大小信息
	QPoint	m_ZoomInRegionPos;					//视频放大区域位置信息
	yuvFrameBuf* m_pYuvFrameBuf;				//视频发达区域视频帧缓存buffer指针

	bool m_isShowToolbar;						//用户选择是否使用自带的工具栏 true:显示； false:不显示
	int m_buttonIDs;							//用户选择工具栏上的功能按键 bit1：截图 bit2：区域放大 bit3：录制
	Qt::WindowFlags m_OriWindowFlags;			//原始的窗口标记
 	int m_iZoomInWindowGetYUVFailCount;			//区域放大刷新时获取YUV数据失败的次数统计
};
class CVideoEventFilter : public QObject
{
public:
	CVideoEventFilter(HWND hwnd, QObject* watched, QObject* parent = 0) :
		QObject(parent),
		m_watched(watched),
		m_BrowserHwnd(hwnd)
	{
		m_HidedFlag = FALSE;
	}
	bool eventFilter(QObject* watched, QEvent* event);
private:
	bool isAllCover(HWND hWnd, HWND hWndTop);

	QObject* m_watched;
	HWND m_BrowserHwnd;
	bool m_HidedFlag;
};

#endif //ESDK_MSP_VIDEOWINDOW_H
