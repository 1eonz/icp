/********************************************************************
filename		: 	VideoWindow.h
author			:	caohui
created		    :	2020/10/16
description		:	视频窗口
copyright		:	Copyright (C) 2020-2022
history			:	2020/1/1 初始版本
*********************************************************************/
#include "math.h"
#include "json.h"
#include "WsManager.h"
#include "AppContext.h"
#include "VideoWindow.h"
#include "MsgDispatcher.h"
#include "msp_service_s.h"
#include "../renderplayer/render_player.h"
#include "../renderplayer/qtwindowplayer.h"

#include "mq/restateinfo.h"
#include "video/vsnapshot.h"
#include "video/vtoolpanel.h"
#include "video/VPlayWindow.h"
#include "mediasdk/yuvframeBuffer.h"
#include "customControls/CustomBackgroundWidget.h"
#include "customControls/CustomPushButton.h"

#include <QWidget>
#include <QMessageBox>
#include <QHBoxLayout>
#include <QApplication>
#include <QTOpenGL/QGLWidget>
#include <QGraphicsOpacityEffect>

#include <process.h>
#include <algorithm>

#define TITLE_BTN_WIDTH_EX 16
#define TITLE_BTN_HEIGHT_EX 16

VideoWindow::VideoWindow(int workMode, int id, int width, int height, bool bHide, bool bEnableDrag, int ishowToolbar, int buttonIDs, int createId, std::string strReqId, QWidget* parent) : _id(id)
, m_strReqId(strReqId)
, QWidget(parent)
, m_userWindowId(id)
, m_bMousePressed(false)
, m_nMouseResize(eCursorNormal)
, m_bMouseResizePressed(false)
, m_bZoomInStartFlag(false)
, m_IsShowVideoInfo(false)
, m_pYuvFrameBuf(NULL)
, m_buttonIDs(buttonIDs)
, m_dblcheckFlag(false)
, m_iZoomInWindowGetYUVFailCount(0)
, m_bLastCloseZoomIn(false)
, m_createId(createId)
{
	m_WorkMode = (QMsp_Work_Mode)workMode;
	m_imagePath = QApplication::applicationDirPath() + "/images/";
	m_videoScreenCloseType = NORMAL_SCREEN;
	videoScreenType = NORMAL_SCREEN;
	m_screenMiniType = NORMAL_SCREEN;
	setWindowFlags(Qt::BypassWindowManagerHint | Qt::FramelessWindowHint | Qt::WindowSystemMenuHint | Qt::WindowMinimizeButtonHint | Qt::Window);
	m_pVideoWindow = NULL;
	mainLayout = NULL;
	m_postionStyle = 0;
	topHide = 0;
	leftHide = 0;
	m_width = width;
	m_height = height;
	m_bHide = bHide;
	m_bEnableDrag = bEnableDrag;
	m_BrowserSetHidedFlag = SCREEN_SHOW;
	m_bHasShowArea = true;
	m_bCloseFlag = false;
	installEventFilter(this);
	m_screenBtn = nullptr;
	m_screenCloseBtn = nullptr;
	m_bPanelVisibleFlag = false;
	if (0 == ishowToolbar) {
		m_isShowToolbar = false;
	} else {
		m_isShowToolbar = true;
	}
	if (true == bHide) {
		m_Zorder = 0;
	} else {
		m_Zorder = 2;
	}
	resize(m_width, m_height);
	m_OriWindowFlags = this->windowFlags();
	MSP_LOG_INFO << "[VideoWindow] m_createId:" << m_createId;
}

VideoWindow::~VideoWindow()
{
	MSP_LOG_ENTER;	
	MSP_LOG_EXIT;
}

void VideoWindow::updateVideoCid(int cid)
{
	MSP_LOG_INFO << "[VideoWindow] updateVideoCid old_cid:" << _id << ", new_cid:" << cid;
	_id = cid;
	QString qStrCid = QString::asprintf("%d", _id);
	m_pTitle->setText(qStrCid);
	m_pVtoolPanel->setCid(cid);
	m_pZoomInWindow->setCid(cid);
	m_pSnapShotWindow->setCid(cid);
	refreshWindowBackground();
}

void VideoWindow::InitIconBtn()
{
	setMouseTracking(true);
	this->resize(m_width, m_height);
	initVar();
	prepareUI();
	prepareStyle();
	prepareSlots();
}


void VideoWindow::initVar()
{
	m_pVideoTitleBackground = NULL;                //标题栏背景
	m_pTitle = NULL;                               //标题
	m_pRecorderStatus = NULL;                      //录制状态
	m_pBtnVideoInfo = NULL;                        //视屏信息
	m_pBtnMinimize = NULL;                         //窗口最小化
	m_pBtnMaximize = NULL;                         //窗口最大化
	m_pBtnCloseVideo = NULL;                       //挂断视频
	m_pBtnOtherSetting = NULL;                     //其他设置按钮
	m_pPtzSetting = NULL;                          //其他设置界面
	m_pVtoolPanel = NULL;
}

void VideoWindow::prepareSlots()
{
	connect(m_pVideoBackground, &CCustomBackgroundWidget::setHideFlagSignal, this, &VideoWindow::setHideFlagSlot, Qt::QueuedConnection);
	connect(m_pVtoolPanel, &VToolPanel::signal_Snapshot, this, &VideoWindow::slot_Snapshot, Qt::QueuedConnection);
	connect(m_pVtoolPanel, &VToolPanel::signal_StartRec, this, &VideoWindow::slot_StartRec, Qt::QueuedConnection);
	connect(m_pVtoolPanel, &VToolPanel::signal_StopRec, this, &VideoWindow::slot_StopRec, Qt::QueuedConnection);
	connect(m_pVtoolPanel, &VToolPanel::signal_StartRegionZoomIn, this, &VideoWindow::slot_StartRegionZoomIn, Qt::QueuedConnection);
	connect(m_pVtoolPanel, &VToolPanel::signal_StopRegionZoomIn, this, &VideoWindow::slot_StopRegionZoomIn, Qt::QueuedConnection);
	connect(m_pSnapShotWindow, &SnapShotWindow::signal_EnsureSnapshot, this, &VideoWindow::slot_EnsureSnapshot, Qt::QueuedConnection);
	connect(m_pSnapShotWindow, &SnapShotWindow::signal_CancelSnapshot, this, &VideoWindow::slot_CancelSnapshot, Qt::QueuedConnection);
	connect(m_pTimerZoomInRegionStaPlay, &QTimer::timeout, this, &VideoWindow::slot_RegionZoomInUpdate, Qt::QueuedConnection);
	connect(m_pVtoolPanel, &VToolPanel::signal_RotateClockWise, this, &VideoWindow::slot_RotateClockWise, Qt::QueuedConnection);
	connect(m_pVtoolPanel, &VToolPanel::signal_CounterClockWise, this, &VideoWindow::slot_CounterClockWise, Qt::QueuedConnection);
	connect(m_pBtnCloseVideo, SIGNAL(clicked()), this, SLOT(slot_Close()));
	connect(m_pBtnVideoInfo, SIGNAL(clicked()), this, SLOT(slot_ShowVideoInfo()));
	connect(m_pBtnMinimize, SIGNAL(clicked()), this, SLOT(slot_MinVideoWindow()));
	connect(m_pBtnMaximize, SIGNAL(clicked()), this, SLOT(slot_MaxVideoWindow()));

	connect(m_pclickJudgeTimer, SIGNAL(timeout()), this, SLOT(slot_sendMouseClickEventMsg()));
	connect(m_pdblclickJudgeTimer, SIGNAL(timeout()), this, SLOT(slot_sendMouseDblclickEventMsg()));
}

void VideoWindow::prepareUI()
{
	m_pVideoBackground = new CCustomBackgroundWidget(videoselectBackgruond, this);
	m_pVideoBackground->resize(this->size());
	m_pVideoBackground->move(0, 0);
	m_pVideoBackground->setObjectName("m_pVideoBackground");
	m_pVideoBackground->setAttribute(Qt::WA_ShowWithoutActivating, true);
	m_pVideoBackground->setWindowState(Qt::WindowNoState);
	m_pVideoBackground->setWindowFlags(Qt::FramelessWindowHint | Qt::Tool);
	m_pVideoBackground->setAttribute(Qt::WA_TranslucentBackground);
	m_pVideoBackground->setFocusPolicy(Qt::StrongFocus);  //DTS2018091505423
	m_pVideoBackground->setPaintAccordingType(true);
	m_pVideoBackground->installEventFilter(this);
	m_pVideoBackground->setVisible(false);
	//m_pVideoBackground->setMouseTracking(true);

	//标题栏 /*界面*/
	m_pVideoTitleBackground = new CCustomBackgroundWidget(videotitleBackground, m_pVideoBackground);
	m_pVideoTitleBackground->resize(this->width(), m_pVideoBackground->height());
	m_pVideoTitleBackground->setAttribute(Qt::WA_TranslucentBackground);

	//标题标签
	m_pTitle = new QLabel;
	QString qStrCid = QString::asprintf("  %d", _id);
	m_pTitle->setText(qStrCid);
	 
	//录音状态
	m_pRecorderStatus = new QLabel;
	m_pRecorderStatus->setToolTip(tr("Recording"));
	m_pRecorderStatus->setFixedSize(TITLE_BTN_WIDTH_EX, TITLE_BTN_HEIGHT_EX);

	//分隔线
	QWidget* pSeparatorLine = new QWidget;
	pSeparatorLine->setFixedSize(1, 14);
	pSeparatorLine->setStyleSheet("background-color:#7e7e7e");
	
	//码率信息按键
	m_pBtnVideoInfo = new QPushButton;
	m_pBtnVideoInfo->setToolTip(tr("Video info"));
	m_pBtnVideoInfo->setFixedSize(TITLE_BTN_WIDTH_EX, TITLE_BTN_HEIGHT_EX);

	//窗口最小化
	m_pBtnMinimize = new QPushButton;
	m_pBtnMinimize->setToolTip(tr("Video Min"));
	m_pBtnMinimize->setFixedSize(TITLE_BTN_WIDTH_EX, TITLE_BTN_HEIGHT_EX);

	//窗口最大化
	m_pBtnMaximize = new QPushButton;
	m_pBtnMaximize->setToolTip(tr("Video Max"));
	m_pBtnMaximize->setFixedSize(TITLE_BTN_WIDTH_EX, TITLE_BTN_HEIGHT_EX);

	//码率显示 /*界面*/
	m_pVideoInfo = new VideoInformation(m_pVideoBackground);
	m_pVideoInfo->setAttribute(Qt::WA_TranslucentBackground);
	m_pVideoInfo->setAttribute(Qt::WA_ShowWithoutActivating);
	m_pVideoInfo->setVisible(false);

	//关闭窗口
	m_pBtnCloseVideo = new QPushButton;
	m_pBtnCloseVideo->setToolTip(tr("Video hangup"));
	m_pBtnCloseVideo->setFixedSize(TITLE_BTN_WIDTH_EX, TITLE_BTN_HEIGHT_EX);

	QHBoxLayout* pHboxTitleLayout = new QHBoxLayout;
	pHboxTitleLayout->setContentsMargins(0, 0, 0, 0);
	pHboxTitleLayout->setSpacing(0);
	pHboxTitleLayout->addWidget(m_pTitle);
	pHboxTitleLayout->addWidget(m_pRecorderStatus);
	pHboxTitleLayout->addSpacing(6);
	pHboxTitleLayout->addWidget(pSeparatorLine);
	pHboxTitleLayout->addSpacing(8);
	pHboxTitleLayout->addWidget(m_pBtnVideoInfo);
	pHboxTitleLayout->addSpacing(8);
	pHboxTitleLayout->addWidget(m_pBtnMinimize);
	pHboxTitleLayout->addSpacing(8);
	pHboxTitleLayout->addWidget(m_pBtnMaximize);
	pHboxTitleLayout->addSpacing(6);
	pHboxTitleLayout->addWidget(m_pBtnCloseVideo);
	pHboxTitleLayout->addSpacing(10);
	m_pVideoTitleBackground->setLayout(pHboxTitleLayout);
	m_pVideoTitleBackground->setVisible(true);

	//工具栏 /*界面*/
	m_pVtoolPanel = new VToolPanel(_id, m_pVideoBackground);
	m_pVtoolPanel->init(m_buttonIDs);
	m_pVtoolPanel->setAttribute(Qt::WA_TranslucentBackground);
	m_pVtoolPanel->installEventFilter(m_pVideoBackground);
	m_pVtoolPanel->resize(this->width(), m_pVtoolPanel->height());
	m_pVtoolPanel->move(0, this->height() - m_pVtoolPanel->height());
	m_pVtoolPanel->setVisible(true);

	//截图展示窗口
	m_pSnapShotWindow = new SnapShotWindow(_id, NULL, this);
	m_pSnapShotWindow->setVisible(false);

	//setAcceptDrops(true);//允许拖动
	
	//视频播放窗口的网格布局
	gridlayout = new QGridLayout(this);
	gridlayout->setContentsMargins(0, 0, 0, 0);
	gridlayout->setSpacing(0);
	gridlayout->setObjectName("VideoWindowgridlayout");
	m_pVideoWindow = new QWidget();
	m_pVideoWindow->setObjectName("playwin");
	m_pVideoWindow->setMouseTracking(true);
	gridlayout->addWidget(m_pVideoWindow, 0, 0);
	setLayout(gridlayout);
	setObjectName("mainpanel");

	//创建视频区域放大中展示原视频流小窗口
	m_pZoomInWindow = new VRegionZoomInWindow(_id, this);
	m_pZoomInWindow->setVisible(false);
	//m_pZoomInWindow->setAcceptDrops(true);//允许拖动

	update();
	m_pTimerRecorderStaPlay = new QTimer(this);
	m_pTimerRecorderStaPlay->setInterval(500);//500ms刷新一次
	m_pclickJudgeTimer = new QTimer(this);
	m_pdblclickJudgeTimer = new QTimer(this);
	m_pTimerZoomInRegionStaPlay = new QTimer(this);
}

void VideoWindow::prepareStyle()
{
	const QString m_strIconPath = QApplication::applicationDirPath() + "/res/icon/";
	MSP_LOG_INFO << "VideoWindow::prepareStyle m_strIconPath:" << m_strIconPath.toStdString();
	m_pTitle->setStyleSheet("QLabel{color:#c8c8c8; background:#000000;}");
	m_pTitle->setVisible(true);
	m_pRecorderStatus->setStyleSheet("QLabel{border-image:url(" + m_strIconPath + "Lbl_videorecording.png);}");
	m_pRecorderStatus->setVisible(false);

	m_pBtnVideoInfo->setStyleSheet("QPushButton{border-image:url(" + m_strIconPath + "Btn_videoinfo_N.png);background:transparent;}"
		"QPushButton:hover{border-image:url(" + m_strIconPath + "Btn_videoinfo_H.png)}"
		"QPushButton:pressed{border-image:url(" + m_strIconPath + "Btn_videoinfo_P.png)}"
	);
	m_pBtnMinimize->setStyleSheet("QPushButton{border-image:url(" + m_strIconPath + "minimize_normal.png);background:transparent;}"
		"QPushButton:hover{border-image:url(" + m_strIconPath + "minimize_hover.png)}"
		"QPushButton:pressed{border-image:url(" + m_strIconPath + "minimize_click.png)}"
	);
	m_pBtnMaximize->setStyleSheet("QPushButton{border-image:url(" + m_strIconPath + "restore_normal.png);background:transparent;}"
		"QPushButton:hover{border-image:url(" + m_strIconPath + "restore_hover.png)}"
		"QPushButton:pressed{border-image:url(" + m_strIconPath + "restore_click.png)}"
	);
	m_pBtnVideoInfo->setVisible(true);
	m_pBtnMinimize->setVisible(true);
	m_pBtnMaximize->setVisible(true);
	m_pBtnCloseVideo->setStyleSheet("QPushButton{border-image:url(" + m_strIconPath + "Btn_videoclose_N.png);background:transparent;}"
		"QPushButton:hover{border-image:url(" + m_strIconPath + "Btn_videoclose_H.png)}"
		"QPushButton:pressed{border-image:url(" + m_strIconPath + "Btn_videoclose_P.png)}"
	);
	m_pBtnCloseVideo->setVisible(true);
	showOnTop(true);
}

void VideoWindow::setHideFlagSlot()
{
	MSP_LOG_INFO << "CCustomBackgroundWidget leave";
	QPoint m_MouseLeavePos = QCursor::pos();
	int iWith = m_MouseLeavePos.x() - this->x();
	int iHeight = m_MouseLeavePos.y() - this->y();
	MSP_LOG_INFO << "setHideFlagSlot m_bPanelVisibleFlag=" << m_bPanelVisibleFlag << ", iWith=" << iWith << ", iHeight=" << iHeight;
	if ((0 >= iWith) || (0 >= iHeight) || (this->width() <= iWith) || (this->height() <= iHeight))
	{
		if (true == m_bPanelVisibleFlag) {
			//m_pVideoInfo->setVisible(false);
			//m_IsShowVideoInfo = false;
			m_pVideoBackground->setVisible(false);
			m_bPanelVisibleFlag = false;
		}
	}
	setCursorStyle(m_MouseLeavePos);
}
void VideoWindow::slot_CounterClockWise()
{
	MSP_LOG_INFO << "slot_CounterClockWise start";
	MspMediaManager* mediaManager = &MspMediaManager::getInstance();
	MspVideoProjector* videoRender = nullptr;
	int i_Cid = 0;
	if (-1 != m_createId) {
		i_Cid = m_createId;
	}
	else {
		i_Cid = _id;
	}
	char strCid[20] = "0";
	itoa(i_Cid, strCid, 10);
	videoRender = dynamic_cast<MspVideoProjector*> (mediaManager->getRender(i_Cid));
	if (videoRender == NULL) {
		MSP_LOG_ERROR << "slot_CounterClockWise videoRender is NULL";
		return;
	}
	m_pVtoolPanel->tooltipSetStop();
	MsgDispatcher* pMsgDispatcher = WsManager::getInstance()->getMsgDispatcher();
	std::string strResult = "";

	if (pMsgDispatcher) {
		std::string strrotateCmd = "{\"cmd\" : 65562, \"description\" : \"video_rotate\", \"param\" : {\"direction\" : \"1\", \"reqId\" : 0, \"cid\" : " + std::string(strCid) + "}}";
		pMsgDispatcher->dispatchMsg(strrotateCmd, strResult);
	}
	else {
		MSP_LOG_WARNING << "slot_CounterClockWise cid:" << i_Cid << " failure, pMsgDispatcher not get ";
	}
}
void VideoWindow::slot_RotateClockWise()
{
	MSP_LOG_INFO << "slot_RotateClockWise start";
	MspMediaManager* mediaManager = &MspMediaManager::getInstance();
	MspVideoProjector* videoRender = nullptr;
	int i_Cid = 0;
	if (-1 != m_createId) {
		i_Cid = m_createId;
	}
	else {
		i_Cid = _id;
	}
	char strCid[20] = "0";
	itoa(i_Cid, strCid, 10);
	videoRender = dynamic_cast<MspVideoProjector*> (mediaManager->getRender(i_Cid));
	if (videoRender == NULL) {
		MSP_LOG_ERROR << "slot_RotateClockWise videoRender is NULL";
		return;
	}
	m_pVtoolPanel->tooltipSetStop();
	MsgDispatcher* pMsgDispatcher = WsManager::getInstance()->getMsgDispatcher();
	std::string strResult = "";

	if (pMsgDispatcher) {
		std::string strrotateCmd = "{\"cmd\" : 65562, \"description\" : \"video_rotate\", \"param\" : {\"direction\" : \"0\", \"reqId\" : 0, \"cid\" : " + std::string(strCid) + "}}";
		pMsgDispatcher->dispatchMsg(strrotateCmd, strResult);
	}
	else {
		MSP_LOG_WARNING << "slot_RotateClockWise cid:" << i_Cid << " failure, pMsgDispatcher not get ";
	}
}


//打开截图预览框
void VideoWindow::slot_Snapshot()
{
	MSP_LOG_INFO << "slot_Snapshot start";
	char path[MAX_PATH] = { 0 };
	GetModuleFileName(NULL, path, MAX_PATH);
	std::string strPath(path);
	strPath = strPath.substr(0, strPath.rfind("\\") + 1);
	strPath += "snapShot";
	MSP_LOG_INFO << "VideoWindow::slot_Snapshot strPath:" << strPath;
	QString qStrFilePath = strPath.c_str();
	QDir dir(qStrFilePath);
	if (!dir.exists())
	{
		dir.mkdir(strPath.c_str());
	}
	QDateTime time = QDateTime::currentDateTime();          //获取系统现在的时间
	QString strTime = time.toString("yyyyMMddhhmmss");             //设置显示格式"yyyy-MM-dd hh:mm:ss ddd"
	char strCid[20] = {0};
	itoa(_id, strCid, 10);
	std::string strSnapShotFileName = strPath + "\\" + std::string(strCid);
	strSnapShotFileName += "_" + strTime.toStdString() + ".bmp";
	string::size_type pos = 0;
	while ((pos = strSnapShotFileName.find("\\")) != string::npos)
	{
		strSnapShotFileName = strSnapShotFileName.replace(strSnapShotFileName.find("\\"), 1, "/");
	}

	MspMediaManager* mediaManager = &MspMediaManager::getInstance();
	QtWindowRenderPlayer* videoRender = dynamic_cast<QtWindowRenderPlayer*> (VideoRenderPlayerManager_T.getVideoRenderPlayer(_id));
	if (videoRender == NULL) {
		MSP_LOG_ERROR << "slot_Snapshot videoRender is NULL";
		return;
	}
	videoRender->snapshot(strSnapShotFileName, std::string("bmp"), SnapShotOpt_SaveAfter);
	YuvFrame* pSnapShotYuvFrame = videoRender->getSnapShotYuvFrame();
	MSP_LOG_INFO << "VideoWindow::slot_Snapshot pSnapShotYuvFrame h:" << pSnapShotYuvFrame->h<<" pSnapShotYuvFrame w:"<<pSnapShotYuvFrame->w;
	m_pSnapShotWindow->playOneYuvFrame(pSnapShotYuvFrame);
}

//保存截图
void VideoWindow::slot_EnsureSnapshot()
{
	char path[MAX_PATH] = { 0 };
	GetModuleFileName(NULL, path, MAX_PATH);
	std::string strPath(path);
	strPath = strPath.substr(0, strPath.rfind("\\") + 1);
	strPath += "snapShot";
	MSP_LOG_INFO << "VideoWindow::slot_EnsureSnapshot strPath:" << strPath;
	QString qStrFilePath = strPath.c_str();
	QDir dir(qStrFilePath);
	if (!dir.exists())
	{
		dir.mkdir(strPath.c_str());
	}
	QDateTime time = QDateTime::currentDateTime();          //获取系统现在的时间
	QString strTime = time.toString("yyyyMMddhhmmss");             //设置显示格式"yyyy-MM-dd hh:mm:ss ddd"
	char strCid[20] = "0";
	itoa(_id, strCid, 10);
	std::string strSnapShotFileName = strPath + "\\" + std::string(strCid);
	strSnapShotFileName += "_" + strTime.toStdString() + ".bmp";
	string::size_type pos = 0;
	while ((pos = strSnapShotFileName.find("\\")) != string::npos)
	{
		strSnapShotFileName = strSnapShotFileName.replace(strSnapShotFileName.find("\\"), 1, "/");
	}
	std::string strSnapShotCmd = "{\"description\":\"msp_snapshot\", \"cmd\" : 65552, \"param\" : {\"cid\": " + std::string(strCid) + ", \"SnapshotPath\" : \"" + "auto" + "\", \"SnapshotFormat\" : \"jpg\", \"Opcode\" : 1}}";
	MsgDispatcher* pMsgDispatcher = WsManager::getInstance()->getMsgDispatcher();
	std::string strResult;
	if (pMsgDispatcher) {
		pMsgDispatcher->dispatchMsg(strSnapShotCmd, strResult);
	}
}

//取消截图保存
void VideoWindow::slot_CancelSnapshot()
{
	MSP_LOG_INFO << "VideoWindow::slot_CancelSnapshot";
	m_pSnapShotWindow->deleteSnapShotMemory();
}

//开始录像
void VideoWindow::slot_StartRec() {
	MSP_LOG_INFO << "slot_StartRec start"; 
	MspMediaManager* mediaManager = &MspMediaManager::getInstance();
	MspVideoProjector* videoRender = nullptr;
	int i_Cid = 0;
	if (-1 != m_createId) {
		i_Cid = m_createId;
	} else {
		i_Cid = _id;
	}
	videoRender = dynamic_cast<MspVideoProjector*> (mediaManager->getRender(i_Cid));
	if (videoRender == NULL) {
		MSP_LOG_ERROR << "slot_StartRec videoRender is NULL";
		return;
	}
	m_pVtoolPanel->tooltipSetStop();
	QDateTime time = QDateTime::currentDateTime();          //获取系统现在的时间
	QString strTime = time.toString("yyyyMMddhhmmss");             //设置显示格式"yyyy-MM-dd hh:mm:ss ddd"
	char strCid[20] = "0";
	itoa(i_Cid, strCid, 10);
	std::string strRecFileName = std::string(strCid);
	strRecFileName += "_" + strTime.toStdString();
	MsgDispatcher* pMsgDispatcher = WsManager::getInstance()->getMsgDispatcher();
	std::string strResult = "";

	if (pMsgDispatcher) {
		std::string strSnapShotCmd = "{\"cmd\" : 65553, \"description\" : \"start_LocalRecord\", \"param\" : {\"autoDelete\" : true, \"Type\" : 4, \"cid\" : " + std::string(strCid) + "}}";
		pMsgDispatcher->dispatchMsg(strSnapShotCmd, strResult);
	}else {
		MSP_LOG_WARNING << "slot_StartRec cid:" << i_Cid << " failure, pMsgDispatcher not get ";
	}
	if(!m_pTimerRecorderStaPlay->isActive())
	{
		MSP_LOG_INFO << "[slot_StartRec] begin m_pTimerRecorderStaPlay->start() !";
		connect(m_pTimerRecorderStaPlay,SIGNAL(timeout()),this,SLOT(slot_RecorderStaPlay()));
		m_pTimerRecorderStaPlay->start();
		MSP_LOG_INFO << "[slot_StartRec] end m_pTimerRecorderStaPlay->start() !";
	}
}

//结束录像
void VideoWindow::slot_StopRec() {
	MSP_LOG_ENTER;
	int i_Cid = 0;
	if (-1 != m_createId) {
		i_Cid = m_createId;
	} else {
		i_Cid = _id;
	}
	m_pVtoolPanel->tooltipSetStart();
	if (m_pTimerRecorderStaPlay->isActive()) {
		MSP_LOG_INFO << "[slot_StopRec] begin m_pTimerRecorderStaPlay->stop() !";
		disconnect(m_pTimerRecorderStaPlay, SIGNAL(timeout()), this, SLOT(slot_RecorderStaPlay()));
		m_pTimerRecorderStaPlay->stop();
		MSP_LOG_INFO << "[slot_StopRec] end m_pTimerRecorderStaPlay->stop() !";
	}
	else {
		MSP_LOG_INFO << "[slot_StopRec] m_pTimerRecorderStaPlay not working, return !";
		return;
	}
	MspMediaManager* mediaManager = &MspMediaManager::getInstance();
	MspVideoProjector* videoRender = dynamic_cast<MspVideoProjector*> (mediaManager->getRender(i_Cid));
	if (videoRender == NULL) {
		MSP_LOG_ERROR << "slot_StartRec videoRender is NULL";
		return;
	}
	QDateTime time = QDateTime::currentDateTime();          //获取系统现在的时间
	QString strTime = time.toString("yyyyMMddhhmmss");             //设置显示格式"yyyy-MM-dd hh:mm:ss ddd"
	char strCid[20] = "0";
	itoa(i_Cid, strCid, 10);
	std::string strRecFileName = std::string(strCid);
	strRecFileName += "_" + strTime.toStdString();
	std::string strSnapShotCmd = "{   \"cmd\" : 65554,   \"description\" : \"stop_LocalRecord\",   \"param\" : {     \"cid\" : " + std::string(strCid) + "   }}";
	MsgDispatcher* pMsgDispatcher = WsManager::getInstance()->getMsgDispatcher();
	std::string strResult;
	if (pMsgDispatcher) {
		pMsgDispatcher->dispatchMsg(strSnapShotCmd, strResult);
	}else {
		MSP_LOG_WARNING << "slot_StopRec cid:" << i_Cid << " failure, pMsgDispatcher not get ";
	}
	m_pRecorderStatus->setVisible(false);
	MSP_LOG_EXIT;
}

//启动区域放大
void VideoWindow::slot_StartRegionZoomIn()
{
	MSP_LOG_ENTER;
	MspMediaManager* mediaManager = &MspMediaManager::getInstance();
	MspVideoProjector* videoRender = nullptr;
	int i_Cid = 0;
	if (-1 != m_createId) {
		i_Cid = m_createId;
	}
	else {
		i_Cid = _id;
	}

	videoRender = dynamic_cast<MspVideoProjector*> (mediaManager->getRender(i_Cid));
	if (videoRender == NULL) {
		MSP_LOG_ERROR << "slot_StartRegionZoomIn videoRender is NULL";
		return;
	}
	//启动显示
	m_bZoomInStartFlag = true;
	MSP_LOG_EXIT;
}

//区域放大
void VideoWindow::handle_StartRegionZoomIn(float  xPer, float  yPer, float widthPer, float heightPer)
{
	MSP_LOG_INFO << "[handle_StartRegionZoomIn] cid:" << _id << ", xPer:" << xPer << ", yPer:" << yPer << ", widthPer:" << widthPer << ", heightPer:" << heightPer;
	MspMediaManager* mediaManager = &MspMediaManager::getInstance();
	QtWindowRenderPlayer* videoRender = dynamic_cast<QtWindowRenderPlayer*> (VideoRenderPlayerManager_T.getVideoRenderPlayer(_id));
	if (videoRender == NULL) {
		MSP_LOG_ERROR << "slot_StartRegionZoomIn videoRender is NULL.";
		return;
	}
	if (true == m_pZoomInWindow->isNullYuvFrameBuf()) {
		m_pYuvFrameBuf = videoRender->getYuvFrameBufPtr();
		m_pZoomInWindow->setYuvFrameBuf(m_pYuvFrameBuf);
	}
	videoRender->setZoomInRegion(xPer, yPer, widthPer, heightPer);
	videoRender->SetRegionZoomInStart(true);
	if (!m_pTimerZoomInRegionStaPlay->isActive()) {
		m_pTimerZoomInRegionStaPlay->start(25);//25ms刷新一帧图像
	}
	MSP_LOG_EXIT;
}

//关闭区域放大
void VideoWindow::slot_StopRegionZoomIn()
{
	MSP_LOG_ENTER;
	QtWindowRenderPlayer* videoRender = dynamic_cast<QtWindowRenderPlayer*> (VideoRenderPlayerManager_T.getVideoRenderPlayer(_id));
	m_bZoomInStartFlag = false;
	m_pZoomInWindow->setVisible(false);
	if (m_pTimerZoomInRegionStaPlay->isActive()) {
		m_pTimerZoomInRegionStaPlay->stop();
	}

	MspMediaManager* mediaManager = &MspMediaManager::getInstance();
	if (videoRender == NULL) {
		MSP_LOG_WARNING << "slot_StopRegionZoomIn videoRender is NULL";
		return;
	}
	videoRender->SetRegionZoomInStart(false, m_bLastCloseZoomIn);
	MSP_LOG_EXIT;
}

//定时器刷新视频
void VideoWindow::slot_RegionZoomInUpdate()
{
	//渲染缓存中图像内容
	if (false ==  m_pZoomInWindow->isVisible()) {
		return;
	}
	if (NULL == m_pYuvFrameBuf) {
		MSP_LOG_ERROR << "VRegionZoomInWindow::paintEvent videoRender is NULL";
		return;
	}
	ImageWrapper* m_imagePic = m_pYuvFrameBuf->peek_picbuf();
	if ((NULL == m_imagePic) || (NULL == m_imagePic->_rawdata)){
		m_iZoomInWindowGetYUVFailCount++;
		m_iZoomInWindowGetYUVFailCount %= 100;
		if (0 == m_iZoomInWindowGetYUVFailCount) {
			MSP_LOG_WARNING << "[slot_RegionZoomInUpdate] m_iZoomInWindowGetYUVFailCount=1000";
		}
		return;
	}
	m_pZoomInWindow->update();
}

//显示视频参数信息
void VideoWindow::slot_ShowVideoInfo()
{
	m_IsShowVideoInfo = !m_IsShowVideoInfo;
	if (m_IsShowVideoInfo) {
		int width = 0;
		int height = 0;
		MspMediaManager* mediaManager = &MspMediaManager::getInstance();
		QtWindowRenderPlayer* videoRender = dynamic_cast<QtWindowRenderPlayer*> (VideoRenderPlayerManager_T.getVideoRenderPlayer(_id));
		QString strSize;
		if (videoRender != NULL) {
			videoRender->getPicSize(width, height);
			MSP_LOG_INFO << "[slot_ShowVideoInfo] width:" << width << ", height:" << height;
			strSize.append(QString::number(width)).append("*").append(QString::number(height));
			m_pVideoInfo->setVideoSizeInfo(strSize);
		}
		else {
			strSize.append(QString::number(0)).append("*").append(QString::number(0));
			m_pVideoInfo->setVideoSizeInfo(strSize);
			MSP_LOG_ERROR << "slot_StartRegionZoomIn videoRender is NULL";
		}
		
		char strCid[20] = { 0 };
		itoa(_id, strCid, 10);
		std::string strSnapShotCmd = "{\"description\":\"msp_getVideoInfo\", \"cmd\" : 65555, \"param\" : {\"cid\": " + std::string(strCid) + " } }";
		MsgDispatcher* pMsgDispatcher = WsManager::getInstance()->getMsgDispatcher();
		std::string strResult;
		if (pMsgDispatcher) {
			pMsgDispatcher->dispatchMsg(strSnapShotCmd, strResult);
			MSP_LOG_INFO << "VideoWindow::slot_ShowVideoInfo strResult:" << strResult;
			Json::Reader reader;
			Json::Value root, jsonRsp;

			bool parseFlag = false;
			try {
				parseFlag = reader.parse(strResult, root, false);
				if (parseFlag) {
					if (root.type() == Json::objectValue) {
						long long fBitRate = root["BitRate"].asInt64();
						if (width == 0) {
							fBitRate = 0;
						}
						fBitRate /= 1000;
						m_pVideoInfo->setVideoBitRateInfo(QString::number(fBitRate).append("kbps"));
						int iVideoType = root["VideoType"].asInt();
						if (102 == iVideoType) {
							m_pVideoInfo->setVideoPacketLossRateInfo(QString("h264"));
						}else if (104 == iVideoType) {
							m_pVideoInfo->setVideoPacketLossRateInfo(QString("h265"));
						}
					}
				}
			}
			catch (...) {
				MSP_LOG_ERROR << "slot_ShowVideoInfo get exception";
			}
		}
		else
		{
			m_pVideoInfo->setVideoBitRateInfo(QString::number(0).append("kbps"));
			MSP_LOG_WARNING << "slot_ShowVideoInfo cid:" << _id << " failure, pMsgDispatcher not get ";
		}
		m_pVideoInfo->move(this->width() - m_pVideoInfo->width(), m_pVideoTitleBackground->height());
		m_pVideoInfo->setVisible(true);
	}
	else {
		m_pVideoInfo->setVisible(false);
	}

}


//视频窗口最小化
void VideoWindow::slot_MinVideoWindow()
{
	this->showMinimized();
}

//视频窗口最大化
void VideoWindow::slot_MaxVideoWindow()
{
	const QString m_strIconPath = QApplication::applicationDirPath() + "/res/icon/";
	if (this->isMaximized()) {
		m_pBtnMaximize->setStyleSheet("QPushButton{border-image:url(" + m_strIconPath + "restore_normal.png);background:transparent;}"
			"QPushButton:hover{border-image:url(" + m_strIconPath + "restore_hover.png)}"
			"QPushButton:pressed{border-image:url(" + m_strIconPath + "restore_click.png)}"
		);
		this->showNormal();
	} else {
		m_pBtnMaximize->setStyleSheet("QPushButton{border-image:url(" + m_strIconPath + "restore_max_normal.png);background:transparent;}"
			"QPushButton:hover{border-image:url(" + m_strIconPath + "restore_max_hover.png)}"
			"QPushButton:pressed{border-image:url(" + m_strIconPath + "restore_max_click.png)}"
		);
		this->showMaximized();
	}
}

void VideoWindow::setClose()
{
	MSP_LOG_INFO << "cid:" << _id << " setClose";
	m_pVideoBackground->setVisible(false);
	slot_StopRec();
	m_bLastCloseZoomIn = true;
	slot_StopRegionZoomIn();
	if (m_pTimerZoomInRegionStaPlay->isActive()) {
		m_pTimerZoomInRegionStaPlay->stop();
	}
	if (!m_pSnapShotWindow->isHidden()) {
		MSP_LOG_INFO << "[setClose] m_pSnapShotWindow->close()";
		m_pSnapShotWindow->close();
	}
	setWindowFlags(Qt::FramelessWindowHint | Qt::BypassWindowManagerHint | Qt::Tool);
}

void VideoWindow::slot_Close()
{
	MSP_LOG_INFO << "cid:" << _id << " slot_Close";
	slot_StopRec();
	m_bLastCloseZoomIn = true;
	slot_StopRegionZoomIn();
	if (m_pTimerZoomInRegionStaPlay->isActive()) {
		m_pTimerZoomInRegionStaPlay->stop();
	}
	if (!m_pSnapShotWindow->isHidden()) {
		MSP_LOG_INFO << "[slot_Close] m_pSnapShotWindow->close()";
		m_pSnapShotWindow->close();
	}
	ScreenCloseVideoWindow();
}

void VideoWindow::slot_RecorderStaPlay()
{
    if(m_pRecorderStatus->isVisible()) { //可访问设为不可访问，不可访问设为可访问
        m_pRecorderStatus->setVisible(false);
    }
    else
    {
        m_pRecorderStatus->setVisible(true);
    }
}

void VideoWindow::setVideoTitleName()
{
	QString qStrCid = QString::asprintf("%d",_id);
	m_pTitle->setText(qStrCid);
}

//设置窗口在顶层还是普通层
void VideoWindow::showOnTop(bool isTop)
{
	m_bHide = false;
	if (true == isTop) {
		m_Zorder = 2;
		this->setWindowFlags(m_OriWindowFlags | Qt::WindowStaysOnTopHint);
		this->setVisible(true);
		MSP_LOG_INFO << "showOnTop true";
	}
	else {
		m_Zorder = 1;
		this->setWindowFlags(m_OriWindowFlags | Qt::CustomizeWindowHint);
		this->setVisible(true);
		MSP_LOG_INFO << "showOnTop false";
	}
	if (true == m_isShowToolbar && m_Zorder == 2) {
		m_pVideoBackground->setVisible(true);
	} else {
		m_pVideoBackground->setVisible(false);
	}
}

HWND VideoWindow::getMainHwnd()
{
	return (HWND)this->winId();
}

HWND VideoWindow::getVideoHwnd()
{
	return (HWND)m_pVideoWindow->winId();
}

QWidget* VideoWindow::getVideoQWidget()
{
	return m_pVideoWindow;
}

//隐藏、显示窗口
void VideoWindow::hideWindow()
{
	m_bHide = true;
	m_pVideoBackground->setVisible(false);
	this->setVisible(false);
}

void VideoWindow::setCloseFlag()
{
	m_bCloseFlag = true;
	setClose();
}

//恢复隐藏前的窗口显示
void VideoWindow::recoverWindow()
{
	this->showNormal();
	this->show();
}

void VideoWindow::showScreenBtn()
{
	if (m_screenBtn) {
		m_screenBtn->show();
		m_screenBtn->move(m_width - BUTTON_SMALL - BUTTON_SMALL, 0);
	}
	if (m_screenCloseBtn) {
		m_screenCloseBtn->show();
		m_screenCloseBtn->move(m_width - BUTTON_SMALL, 0);
	}
}

void VideoWindow::moveVideoWindowXYWH(int posX, int posY, int width, int height)
{
	m_rect.left = posX;
	m_rect.top = posY;
	m_rect.right = posX + width;
	m_rect.bottom = posY + height;
	m_width = width;
	m_height = height;
	resize(m_width, m_height);
	this->move(posX, posY);
	m_pVideoBackground->move(posX, posY);
	refreshWindowBackground();
}

void VideoWindow::setBrowserAndForegroundHwndAndOverlookHwnds(HWND hwnd, std::set<HWND> hForegroundStagHwndSet, std::set<HWND> hOverLookHwndSet)
{
	m_BrowserHwnd = hwnd;
	m_hForegroundStagHwndSet = hForegroundStagHwndSet;
	m_hOverLookHwndSet = hOverLookHwndSet;
}

void VideoWindow::setVideoWindowFlag(BROWSER_SET_VIDEO_SCREEN_TYPE value)
{
	m_BrowserSetHidedFlag = value;
}

void VideoWindow::setSessionId(int value)
{
	m_SessionId = value;
}

void VideoWindow::setFirstCoverBrowserFlag(bool value)
{
	FirstCoverFlaglock.lock();
	m_bFirstCoverBrowserFlag = value;
	FirstCoverFlaglock.unlock();
}

void VideoWindow::setFirstCutinBrowserFlag(bool value)
{
	FirstCutinFlaglock.lock();
	m_bFirstCutinBrowserFlag = value;
	FirstCutinFlaglock.unlock();
}

void VideoWindow::setWindowIsEnableDrag(bool value)
{
	MSP_LOG_INFO << "[VideoWindow] setWindowIsEnableDrag:" << value << ", cID:" << _id;
	m_bEnableDrag = value;
}

void VideoWindow::setShowWindowBorder(bool value)
{
	//标题栏、工具栏边框不再入框显示
	MSP_LOG_INFO << "[setShowWindowBorder] m_Zorder :" << m_Zorder << ", m_bHide:" << m_bHide << ", m_isShowToolbar:" << m_isShowToolbar << ", value:" << value;
	if (false == m_bHide) {
		m_pVideoBackground->setVisible(value);
	}
	m_isShowToolbar = value;
}

bool VideoWindow::getFirstCoverBrowserFlag()
{
	return m_bFirstCoverBrowserFlag;
}

bool VideoWindow::getFirstCutinBrowserFlag()
{
	return m_bFirstCutinBrowserFlag;
}

std::set<HWND> VideoWindow::gethForegroundStagHwndSet()
{
	return m_hForegroundStagHwndSet;
}

LONG VideoWindow::getWidth()
{
	return m_width;
}

LONG VideoWindow::getHeight()
{
	return m_height;
}

LONG VideoWindow::getLeft()
{
	return m_rect.left;
}

LONG VideoWindow::getTop()
{
	return m_rect.top;
}

UINT VideoWindow::getPostionStyle()
{
	return m_postionStyle;
}

bool VideoWindow::getVideoHideFlag()
{
	return m_BrowserSetHidedFlag;
}

bool VideoWindow::divHasShowArea()
{
	return m_bHasShowArea;
}

std::set<HWND> VideoWindow::getOverlookHwndSet()
{
	return m_hOverLookHwndSet;
}

int VideoWindow::getWorkMode()
{
	return (int)m_WorkMode;
}

void VideoWindow::setVideoWindowSize(RECT rect)
{
	m_rect = rect;
	if ((m_width != rect.right - rect.left) || (m_height != rect.bottom - rect.top)) {
		m_width = rect.right - rect.left;
		m_height = rect.bottom - rect.top;
		resize(m_width, m_height);
		if (m_pVideoWindow) {
			m_pVideoWindow->resize(m_width, m_height);
		}
		if (m_screenBtn) {
			m_screenBtn->move(m_width - BUTTON_SMALL - BUTTON_SMALL, 0);
		}
		if (m_screenCloseBtn) {
			m_screenCloseBtn->move(m_width - BUTTON_SMALL, 0);
		}
	}
}

/*
	通过rect，video在浏览器工作区域的偏移量和窗口大小
	通过out_rect，浏览器工作区域的窗口大小
	判断当前窗口的位置风格
	scrollOffsetLeft：滚轮的X轴坐标
	scrollOffsetTop：滚轮的Y轴坐标
	browerWidth: 浏览器工作窗口宽
	browerHeight: 浏览器工作窗口高
	返回值：0:隐藏；1：部分显示 2：全部显示
*/
int VideoWindow::checkPostionStyle(int scrollOffsetLeft, int scrollOffsetTop, int browerWidth, int browerHeight)
{
	return 0;
}

void VideoWindow::closeEvent(QCloseEvent* event)
{
	MSP_LOG_INFO << "[closeEvent] m_bCloseFlag:" << m_bCloseFlag;
	if (true == m_bCloseFlag) {
		emit closeWindow(_id, this);
	}
	else {
		slot_StopRec();
		m_bLastCloseZoomIn = true;
		slot_StopRegionZoomIn();
		if (m_pTimerZoomInRegionStaPlay->isActive()) {
			m_pTimerZoomInRegionStaPlay->stop();
		}
		if (!m_pSnapShotWindow->isHidden()) {
			MSP_LOG_INFO << "[closeEvent] m_pSnapShotWindow->close()";
			m_pSnapShotWindow->close();
		}
		m_pVideoBackground->setVisible(false);
		setWindowFlags(Qt::FramelessWindowHint | Qt::BypassWindowManagerHint | Qt::Tool);
		ScreenCloseVideoWindow();
		event->ignore();
	}
}

bool VideoWindow::eventFilter(QObject* watched, QEvent* event)
{
	return QWidget::eventFilter(watched, event);
}

bool VideoWindow::event(QEvent* event)
{
	if (QEvent::Enter == event->type()) {
		QPoint qCursorPos = this->mapFromGlobal(QCursor::pos());
		if (qCursorPos.y() <= 22 || this->height() - qCursorPos.y() <= 27) {
			QApplication::restoreOverrideCursor();
			this->setCursor(Qt::ArrowCursor);
		}
		if (true != m_bPanelVisibleFlag && m_isShowToolbar == true) {
			m_pVideoBackground->setVisible(true);
			m_pVideoBackground->move(this->pos());
			m_bPanelVisibleFlag = true;
		}
	}
	else if (QEvent::Leave == event->type()) {
		QPoint m_MouseLeavePos = QCursor::pos();
		int iWith = m_MouseLeavePos.x() - this->x();
		int iHeight = m_MouseLeavePos.y() - this->y();
		if( (0 >= iWith) || (0 >= iHeight) || (this->width() <= iWith) || (this->height() <= iHeight))
		{
			if (true == m_bPanelVisibleFlag) {
				m_pVideoBackground->setVisible(false);
				m_bPanelVisibleFlag = false;
			}
		}
		QApplication::restoreOverrideCursor();
		this->setCursor(Qt::ArrowCursor);
	}
	if (event->type() == QEvent::WindowStateChange) {
		m_pVideoWindow->resize(this->size());
		m_pVideoBackground->move(this->pos());
	}
	else if (event->type() == QEvent::Resize) {
		int iPosX = this->pos().x();
		m_pVideoBackground->resize(this->size());
		m_pVideoTitleBackground->resize(this->width(), m_pVideoTitleBackground->height());
		m_pVtoolPanel->resize(this->width(), m_pVtoolPanel->height());
		m_pVtoolPanel->move(0, this->height() - m_pVtoolPanel->height());
	}
	else if (QEvent::NonClientAreaMouseButtonPress == event->type()) {
		m_bMousePressed = true;
	}
	else if (QEvent::MouseButtonDblClick == event->type()) {
		m_dblcheckFlag = true;
		m_pdblclickJudgeTimer->stop();
		m_pdblclickJudgeTimer->start(550);//500ms双击事件判断的官方时间间隔
	}
	return QWidget::event(event);
}

void VideoWindow::ChangeVideoWindow()
{
	if (NORMAL_SCREEN == videoScreenType) {
		videoScreenType = FULL_SCREEN;
		this->showFullScreen();
	}
	else if (FULL_SCREEN == videoScreenType) {
		videoScreenType = NORMAL_SCREEN;
		this->showNormal();
	}
}

void VideoWindow::ScreenCloseVideoWindow()
{
	m_bCloseFlag = true;
	if (NORMAL_SCREEN == m_videoScreenCloseType) {
		char strCid[20] = "0";
		char windowHandleBuf[20] = "0";
		char userWindowIdBuf[20] = "0";
		itoa(_id, strCid, 10);
		itoa((int)m_pVideoWindow->winId(), windowHandleBuf, 10);
		itoa(m_userWindowId, userWindowIdBuf, 10);
		std::string strCloseRep =
			"{\
			\"rsp\" : 20480,\
			\"cid\" : " + std::string(strCid) + ",\
			\"userWindowId\" : " + std::string(userWindowIdBuf) + ",\
			\"description\" : \"close_window_button\",\
			\"windowHandle\" : " + std::string(windowHandleBuf) + ",\
			\"reqId\" : " + "\"" + std::string(m_strReqId) + "\"" + "\
			}";
		WsManager::getInstance()->send(m_SessionId, strCloseRep);
	}
}

void VideoWindow::slot_sendMouseClickEventMsg()
{
	m_pclickJudgeTimer->stop();
	char strCid[20] = "0";
	std::string strEventID = "";// 窗口被操作的事件ID，1：单击;  2：双击
	if (!m_dblcheckFlag) {
		strEventID = "1";//单击事件
	}
	else {
		strEventID = "2";//双击事件
	}
	itoa(_id, strCid, 10);
	std::string strMouseClickEventMsg =
		"{\
			\"rsp\" : 258049,\
			\"description\" : \"OnWindowOperateEvent\",\
			\"result\" : " + std::string("0") + ",\
			\"reqId\" : " + "\"" + std::string(m_strReqId) + "\"" + ",\
			\"param\" : \
			{\"cid\" : " + std::string(strCid) + ",\
			\"eventID\" : " + strEventID + "}\
		}";
	WsManager::getInstance()->send(m_SessionId, strMouseClickEventMsg);
}

void VideoWindow::slot_sendMouseDblclickEventMsg()
{
	m_pdblclickJudgeTimer->stop();
	m_dblcheckFlag = false;
}

void VideoWindow::mousePressEvent(QMouseEvent* event)
{
	//m_pVideoInfo->setVisible(false);
	//m_IsShowVideoInfo = false;
	m_pVideoBackground->setVisible(false);
	m_bPanelVisibleFlag = false;
	m_MouseLastPressPos = event->globalPos();
	if (eCursorNormal != m_nMouseResize) { //先保证边界检测
		m_bMouseResizePressed = true;
		m_ResizePressPos = event->globalPos();
		MSP_LOG_INFO << "mousePressEvent xpos:" << m_ResizePressPos.x() << ", ypos:" << m_ResizePressPos.y();
	}else if (event->button() == Qt::LeftButton &&
		this->rect().contains(event->globalPos() - this->frameGeometry().topLeft()))
	{
		m_MousePressPos = event->globalPos();
		m_bMousePressed = true;
	}
	m_pclickJudgeTimer->stop();
	m_pclickJudgeTimer->start(500);//判断是否是双击事件，500ms双击事件判断的官方时间间隔
	event->ignore();    //表示不在继续向下传递事件，其他的控件不可以去获取
}

void VideoWindow::mouseReleaseEvent(QMouseEvent* event)
{
	if (m_isShowToolbar == true) {
		m_pVideoBackground->setVisible(true);
	}
	m_bPanelVisibleFlag = true;
	if (true == m_bMousePressed) {
		if (m_bZoomInStartFlag) {//区域放大功能开启中
			if (true == m_pZoomInWindow->isVisible()) {//放大区间已经选择
				m_pVideoBackground->move(this->pos());
				m_pZoomInWindow->move(this->x() + this->width() - m_pZoomInWindow->width() - 1, this->y() + 20);
			}
			else {//放大区间还没有选择
				m_MouseMovePos = event->globalPos();
				//鼠标按下和松开时鼠标位置不在视频窗口内的情况，都作为无效区域放大处理。
				if ((m_MousePressPos.x() < this->x()) || (m_MousePressPos.y() < this->y()) || (m_MousePressPos.x() - this->x() > this->width()) || (m_MousePressPos.y() - this->y() > this->height())) {
					MSP_LOG_ERROR << "down zoomin region is out of the video window";
					event->ignore();
					return;
				}
				if ((m_MouseMovePos.x() < this->x()) || (m_MouseMovePos.y() < this->y()) || (m_MouseMovePos.x() - this->x() > this->width()) || (m_MouseMovePos.y() - this->y() > this->height())) {
					MSP_LOG_ERROR << "up zoomin region is out of the video window";
					event->ignore();
					return;
				}
				m_ZoomInRegionPos.setX(abs(m_MousePressPos.x() - this->x()));
				m_ZoomInRegionPos.setY(abs(m_MousePressPos.y() - this->y()));
				m_ZoomInRegionSize.setWidth(abs(m_MouseMovePos.x() - m_MousePressPos.x()));
				m_ZoomInRegionSize.setHeight(abs(m_MouseMovePos.y() - m_MousePressPos.y()));
				MSP_LOG_INFO << "ZoomInRegion information x:" << m_ZoomInRegionPos.x() << ", y:" << m_ZoomInRegionPos.y() << ", width:" << m_ZoomInRegionSize.width() << ", height:" << m_ZoomInRegionSize.height();
				//设置小窗口的位置和大小
				int iWidth = this->width();
				int iHeight = this->height();
				m_pZoomInWindow->resize(iWidth / 5, iHeight / 5);
				m_pZoomInWindow->move(this->x() + this->width() - m_pZoomInWindow->width() - 1, this->y() + 20);
				float x = m_ZoomInRegionPos.x();
				float y = m_ZoomInRegionPos.y();
				float width = m_ZoomInRegionSize.width();
				float height = m_ZoomInRegionSize.height();
				handle_StartRegionZoomIn(x / this->width(), y / this->height(), width / this->width(), height / this->height());
				m_pZoomInWindow->setVisible(true);
			}
		}
		else {//区域放大功能关闭中
			m_pVideoBackground->move(this->pos());
		}
		m_bMousePressed = 0;
	}
	else if ((true == m_bMouseResizePressed) && (event->button() == Qt::LeftButton)){
		QPoint qPoint = event->globalPos();
		if (eCursorHor == m_nMouseResize) {
			this->resize(this->width() + qPoint.x() - m_ResizePressPos.x(), this->height());
		} else {
			this->resize(this->width() + qPoint.x() - m_ResizePressPos.x(), this->height() + qPoint.y() - m_ResizePressPos.y());
		}
		m_bMousePressed = false;
		m_bMouseResizePressed = false;
		m_ResizePressPos.setX(0);
		m_ResizePressPos.setY(0);
	}
	event->ignore();
}

void VideoWindow::mouseMoveEvent(QMouseEvent* event)
{
	m_MouseMovePos = event->globalPos();
	if (m_bMousePressed) { //鼠标按下移动
		//区域放大功能启动
		if (m_bZoomInStartFlag) {
			if (true == m_pZoomInWindow->isVisible()) {//放大区间已经选择
				m_pZoomInWindow->move(this->x() + this->width() - m_pZoomInWindow->width() - 1, this->y() + 20);
				if (m_bEnableDrag == true) {
					this->move(this->pos() + m_MouseMovePos - m_MousePressPos);
				}
				m_MousePressPos = m_MouseMovePos;
				return;
			}
			else {//放大区间还没有选择
				return;
			}
		}
		//区域放大功能关闭
		if(m_bEnableDrag == true){
			this->move(this->pos() + m_MouseMovePos - m_MousePressPos);
		}
		m_MousePressPos = m_MouseMovePos;
		return;
	}
	QPoint qCursorPos = this->mapFromGlobal(QCursor::pos());
	setCursorStyle(qCursorPos);
	event->ignore();
}

int VideoWindow::setCursorStyle(const QPoint& curPoint)
{
	int xPos = curPoint.x();
	int yPos = curPoint.y();
	int xSize = this->width() - curPoint.x();
	int ySize = this->height() - curPoint.y();
	if (m_bMouseResizePressed) {
		return m_nMouseResize;
	}
	if (xSize <= 5 && ySize > 27 && ySize <= 32) {
		if (m_nMouseResize != eCursorHorVer) {
			QApplication::restoreOverrideCursor();
			QApplication::setOverrideCursor(QCursor(Qt::SizeFDiagCursor));
			this->setCursor(Qt::SizeFDiagCursor);
			m_nMouseResize = eCursorHorVer;
		}
	} else if (xSize <= 5 && yPos > 22) {
		if (m_nMouseResize != eCursorHor) {
			QApplication::restoreOverrideCursor();
			QApplication::setOverrideCursor(QCursor(Qt::SizeHorCursor));
			this->setCursor(Qt::SizeHorCursor);
			m_nMouseResize = eCursorHor;
		}
	}
	else {
		QApplication::restoreOverrideCursor();
		this->setCursor(Qt::ArrowCursor);
		m_nMouseResize = eCursorNormal;
	}

	return m_nMouseResize;
}

void VideoWindow::onUpdateVideoWindow(int width, int height)
{
	if ((height >= BUTTON_SMALL) && (width >= BUTTON_SMALL)) {
		m_screenCloseBtn->move(width - BUTTON_SMALL, height - BUTTON_SMALL);
		m_screenCloseBtn->resize(BUTTON_SMALL, BUTTON_SMALL);
		m_screenCloseBtn->raise();
		m_screenBtn->move(width - BUTTON_SMALL - BUTTON_SMALL, height - BUTTON_SMALL);
		m_screenBtn->resize(BUTTON_SMALL, BUTTON_SMALL);
		m_screenBtn->raise();
	}
}

void VideoWindow::refreshWindowBackground()
{
	if (2000000001 <= _id) {
		QPalette pal(this->palette());
		QBrush brush = pal.background();
		QPixmap pix = brush.texture();
		pal.setBrush(QPalette::Background, QBrush(pix.scaled(this->size(), Qt::IgnoreAspectRatio, Qt::SmoothTransformation)));
		this->setPalette(pal);
	}
}

bool CVideoEventFilter::eventFilter(QObject* watched, QEvent* event)
{
	bool bBrowserSetHidedFlag = ((VideoWindow*)m_watched)->getVideoHideFlag();
	bool bResult = FALSE;
	if (SCREEN_HIDED == bBrowserSetHidedFlag) {
		return TRUE;
	}
	std::cout << "event Type:" << event->type() << std::endl;
	if ((1 == ((VideoWindow*)m_watched)->getWorkMode()) && (AppContext_T.GetCoverFlag())) {
		return TRUE;
	}
	if (watched == m_watched) {
		std::cout << "eventFilter:" << event->type() << std::endl;
		switch (event->type())
		{
		case QEvent::UpdateRequest:
		{
			if (bBrowserSetHidedFlag = SCREEN_HIDE) {//确认browser窗口已经隐藏标记
				((VideoWindow*)m_watched)->setVideoWindowFlag(SCREEN_HIDED);
			}
		}
		break;
		case QEvent::ScreenChangeInternal://屏幕上的内容无效，发送到窗口，并需要从后台存储刷新
		{
			HWND hTopHwnd = ::GetForegroundWindow();
			if ((hTopHwnd != m_BrowserHwnd) && (isAllCover(m_BrowserHwnd, hTopHwnd))) {
				std::cout << "close :" << event->type() << ", m_BrowserHwnd:" << m_BrowserHwnd << ", hTopHwnd:" << hTopHwnd << std::endl;
				((VideoWindow*)m_watched)->hide();
				AppContext_T.SetCoverFlag(true);
			}
		}
		break;
		default:
			return FALSE;
		}
	}
	return bResult;
}

bool CVideoEventFilter::isAllCover(HWND hWnd, HWND hWndTop) {
	BOOL bCovered = FALSE;
	if (hWnd == NULL)
	{
		return bCovered;
	}
	// 这个函数暂时不支持子窗口
	if ((::GetWindowLong(hWnd, GWL_STYLE) & WS_CHILD) == WS_CHILD)
	{
		return bCovered;
	}
	RECT rcTarget;
	::GetWindowRect(hWnd, &rcTarget);
	RECT rgnAboveWnds;
	rgnAboveWnds.left = -1;
	rgnAboveWnds.top = -1;
	rgnAboveWnds.right = -1;
	rgnAboveWnds.bottom = -1;
	HWND hAboveWnd = hWnd;

	while ((hAboveWnd = ::GetNextWindow(hAboveWnd, GW_HWNDPREV)) != NULL)
	{
		if (!::IsWindowVisible(hAboveWnd))
		{
			continue;
		}

		RECT rcAboveWnd;
		::GetWindowRect(hWndTop, &rcAboveWnd);
		if ((rgnAboveWnds.left == -1) || (rgnAboveWnds.left > rcAboveWnd.left))
		{
			rgnAboveWnds.left = rcAboveWnd.left;
		}
		if ((rgnAboveWnds.top == -1) || (rgnAboveWnds.top > rcAboveWnd.top))
		{
			rgnAboveWnds.top = rcAboveWnd.top;
		}
		if ((rgnAboveWnds.right == -1) || (rgnAboveWnds.right < rcAboveWnd.right))
		{
			rgnAboveWnds.right = rcAboveWnd.right;
		}
		if ((rgnAboveWnds.bottom == -1) || (rgnAboveWnds.bottom < rcAboveWnd.bottom))
		{
			rgnAboveWnds.bottom = rcAboveWnd.bottom;
		}
		if ((rgnAboveWnds.left <= rcTarget.left)
			&& (rgnAboveWnds.top <= rcTarget.top)
			&& (rgnAboveWnds.right >= rcTarget.right)
			&& (rgnAboveWnds.bottom >= rcTarget.bottom)
			) {
			bCovered = TRUE;
			break;
		}
		break;
	}

	return bCovered;
}

