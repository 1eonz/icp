/********************************************************************
Copyright 2012,TD-Tech. Co., Ltd.
Filename:    vtoolpanel.cpp
Author:      Wu yu wei
Created:     2012/12/16 18:30
Description: 视频操作工具条
*********************************************************************/
#pragma once
#define WIN32_LEAN_AND_MEAN
#include <QVBoxLayout>
#include <QPushButton>
#include <QDockWidget>
#include <QApplication>
#include "common/log/logsrv.h"
#include "common/msp_common_def.h"
#include "window/VideoWindow.h"
#include "AppContext.h"
#include <QMessageBox>

//#include "ace/Singleton.h"
//#include "ace/Null_Mutex.h"
//
//#include "sdk/include/appcontext.h"
//#include "app/biz/sds/sds_exmpp_zip.h"

#include "vtoolpanel.h"
//#include "util/uifactory.h"
//#include "mq/guievtnotifier.h"
//#include "main/uicontext.h"
//#include "operationmanager.h"
//#include "resourceinfo.h"
//#include "videodispatch.h"
//#include "util/uiutility.h"
//#include "sdk/include/uiparameter.h"
//#include "videocirculate.h"
//#include "appcontext.h"
//#include "dcstate.h"
//#include "mediamanager.h"
//#include "videoopmanager.h"
//#include "videoonwall.h"
//#include "gui/mq/qt_mediamanager.h"
//#include "Mmsystem.h"
#include "customControls/CustomBackgroundWidget.h"
//#include "logger.h"
//#include "sdk/include/sdk_helper.h"
#include "customControls/CustomPushButton.h"
//#include "customControls/CCustomMessageDialog.h"
//#include "sdk/util/helper.h"
//#include "gui/util/uiutility.h"

extern QMutex zipmutex;//压缩线程锁，需为全局变量，否则不起效 mainwindow.cpp 63

VToolPanel::VToolPanel(long long resID, QWidget *parent) :
    QWidget(parent)
  , m_resID(resID)
{
    pVideoWindow = (VideoWindow*)parent;
}

void VToolPanel::init(int ibuttonIDs)
{
    m_ibuttonIDs = ibuttonIDs;

	initVarUI();
	prepareUI();
	prepareStyle();
    prepareSlots();
}

void VToolPanel::setWindowSize(int width, int height)
{
    this->resize(width, height);
}

void VToolPanel::setCid(int cid)
{
    m_resID = cid;
}

void VToolPanel::setbuttonIDs(int ibuttonIDs)
{
    m_ibuttonIDs = ibuttonIDs;
}

void VToolPanel::initVarUI()
{
    m_pBackgroundWidget = NULL;               //背景图
    rec_start_button = NULL;                              // 录像启动
    rec_stop_button = NULL;                               // 录像停止
    snapshot_button = NULL;                               // 截图  
    m_pBtnRegionZoomIn = NULL;                               // 区域放大
	m_pBtnRotateClockwise = NULL;
	m_pBtnCounterClockwise = NULL;
    m_bRatioModeFlag = true;
    m_recstart = false;
}
void VToolPanel::prepareUI()
{
    this->setFocusPolicy(Qt::NoFocus);
    m_strIconPath = QApplication::applicationDirPath() + "/res/icon/";

    //背景图
    m_pBackgroundWidget = new CCustomBackgroundWidget(videotoolBackground);
    this->setFixedHeight(m_pBackgroundWidget->height());

    //录像开始
    rec_start_button = new CCustomPushButton;
    rec_start_button->setToolTip(tr("recording start"));
    rec_start_button->setObjectName("start");
    rec_start_button->setFixedSize(VT_WIDTH_BT, VT_HEIGHT_BT);
    rec_start_button->setCheckable(true);
	rec_start_button->setChecked(true);
	if (0 == (m_ibuttonIDs & 0x04)) {
		rec_start_button->setVisible(false);
	}
	
    // 截图
    snapshot_button = new CCustomPushButton;
    snapshot_button->setToolTip(tr("snapshot"));
    snapshot_button->setObjectName("snapshot");
    snapshot_button->setFixedSize(VT_WIDTH_BT, VT_HEIGHT_BT);
    snapshot_button->setFocusPolicy(Qt::NoFocus);
	snapshot_button->setCheckable(false);
	if (0 == (m_ibuttonIDs & 0x01)) {
        snapshot_button->setVisible(false);
	}

	// 顺时针旋转
	m_pBtnRotateClockwise = new CCustomPushButton;
	m_pBtnRotateClockwise->setToolTip(tr("rotate clockwise"));
	m_pBtnRotateClockwise->setObjectName("rotate clockwise");
	m_pBtnRotateClockwise->setFixedSize(VT_WIDTH_BT, VT_HEIGHT_BT);
	m_pBtnRotateClockwise->setFocusPolicy(Qt::NoFocus);
	m_pBtnRotateClockwise->setCheckable(false);
	if (0 == (m_ibuttonIDs & 0x01)) {
		m_pBtnRotateClockwise->setVisible(false);
	}

	// 逆时针旋转
	m_pBtnCounterClockwise = new CCustomPushButton;
	m_pBtnCounterClockwise->setToolTip(tr("counter clockwise"));
	m_pBtnCounterClockwise->setObjectName("counter clockwise");
	m_pBtnCounterClockwise->setFixedSize(VT_WIDTH_BT, VT_HEIGHT_BT);
	m_pBtnCounterClockwise->setFocusPolicy(Qt::NoFocus);
	m_pBtnCounterClockwise->setCheckable(false);
	if (0 == (m_ibuttonIDs & 0x01)) {
		m_pBtnCounterClockwise->setVisible(false);
	}
    //区域放大
    m_pBtnRegionZoomIn = new CCustomPushButton;
    m_pBtnRegionZoomIn->setToolTip(tr("Ignore aspect ratio"));
    m_pBtnRegionZoomIn->setFixedSize(VT_WIDTH_BT, VT_HEIGHT_BT);
    m_pBtnRegionZoomIn->setCheckable(true);
	m_pBtnRegionZoomIn->setChecked(false);
	if (0 == (m_ibuttonIDs & 0x02)) {
        m_pBtnRegionZoomIn->setVisible(false);
	}

    QHBoxLayout * layout = new QHBoxLayout(this);
    layout->setSpacing(15);
	layout->setContentsMargins(0, 0, 0, 0);
    layout->setSpacing(0);
    layout->addSpacing(4);
    layout->addStretch();
    layout->addWidget(m_pBtnRegionZoomIn,Qt::AlignCenter);
    layout->addWidget(rec_start_button,Qt::AlignCenter);
    layout->addWidget(snapshot_button, Qt::AlignCenter);
	layout->addWidget(m_pBtnRotateClockwise, Qt::AlignCenter);
	layout->addWidget(m_pBtnCounterClockwise, Qt::AlignCenter);
	
    m_pBackgroundWidget->setLayout(layout);

    QHBoxLayout* pLayout = new QHBoxLayout;
    pLayout->setContentsMargins(0,0,0,0);
    pLayout->setSpacing(0);
    pLayout->addWidget(m_pBackgroundWidget);
    setLayout(pLayout);
}

void VToolPanel::prepareStyle()
{
    rec_start_button->setStyleSheet("QPushButton{border-image:url(" + m_strIconPath + "Btn_videorecord_N.png);background:transparent;}"
                                    "QPushButton:hover{border-image:url(" + m_strIconPath + "Btn_videorecord_H.png)}"
                                    "QPushButton:pressed{border-image:url(" + m_strIconPath + "Btn_videorecord_P.png)}"
                                    "QPushButton:!enabled{border-image:url(" + m_strIconPath + "Btn_videorecord_D.png)}"
                                    );
	m_pBtnRegionZoomIn->setStyleSheet("QPushButton{border-image:url(" + m_strIconPath + "PTZ_zoomin_normal.png);background:transparent;}"
		                           "QPushButton:checked{border-image:url(" + m_strIconPath + "PTZ_zoomin_click.png)}"
                                   "QPushButton:pressed{border-image:url(" + m_strIconPath + "PTZ_zoomin_click.png)}"
                                   "QPushButton:checked:pressed{border-image:url(" + m_strIconPath + "PTZ_zoomin_normal.png)}"
		                           "QPushButton:checked:!enabled{border-image:url(" + m_strIconPath + "PTZ_zoomin_normal.png)}"
                                    );
    snapshot_button->setStyleSheet("QPushButton{border-image:url(" + m_strIconPath + "Btn_jiepin_N.png);background:transparent;}"
                                   "QPushButton:hover{border-image:url(" + m_strIconPath + "Btn_jiepin_H.png)}"
                                   "QPushButton:pressed{border-image:url(" + m_strIconPath + "Btn_jiepin_P.png)}"
                                   "QPushButton:!enabled{border-image:url(" + m_strIconPath + "Btn_jiepin_D.png)}"
                                   );
	m_pBtnRotateClockwise->setStyleSheet("QPushButton{border-image:url(" + m_strIconPath + "Btn_Rotate_clockwise_N.png);background:transparent;}"
		"QPushButton:hover{border-image:url(" + m_strIconPath + "Btn_Rotate_clockwise_H.png)}"
		"QPushButton:pressed{border-image:url(" + m_strIconPath + "Btn_Rotate_clockwise_H.png)}"
		"QPushButton:!enabled{border-image:url(" + m_strIconPath + "Btn_Rotate_clockwise_H.png)}"
	);
	m_pBtnCounterClockwise->setStyleSheet("QPushButton{border-image:url(" + m_strIconPath + "Btn_Counter_clockwise_N.png);background:transparent;}"
		"QPushButton:hover{border-image:url(" + m_strIconPath + "Btn_Counter_clockwise_H.png)}"
		"QPushButton:pressed{border-image:url(" + m_strIconPath + "Btn_Counter_clockwise_H.png)}"
		"QPushButton:!enabled{border-image:url(" + m_strIconPath + "Btn_Counter_clockwise_H.png)}"
	);
	
}

void VToolPanel::prepareSlots()
{
    //区域放大
    connect(m_pBtnRegionZoomIn,SIGNAL(toggled(bool)),this,SLOT(slot_RegionZoomIn(bool)));
    //录像开始
    connect(rec_start_button,SIGNAL(toggled(bool)),this,SLOT(do_rec_Manage(bool)));
    // 截图
    connect(snapshot_button, SIGNAL(clicked()), this, SLOT(slot_Snapshot()));
	// 顺时针旋转
	connect(m_pBtnRotateClockwise, SIGNAL(clicked()), this, SLOT(slot_RotateClockWise()));
	// 逆时针旋转
	connect(m_pBtnCounterClockwise, SIGNAL(clicked()), this, SLOT(slot_CounterClockWise()));
	
}

//区域放大启动、关闭
void VToolPanel::slot_RegionZoomIn(bool regionZoomInStart)
{
    MSP_LOG_INFO << "slot_RegionZoomIn start:" << regionZoomInStart;
    if (!regionZoomInStart)//区域放大关闭
    {
        emit signal_StopRegionZoomIn();
    }
	else {//区域放大启动
		emit signal_StartRegionZoomIn();
    }
}

void VToolPanel::slot_Snapshot()
{
	MSP_LOG_INFO << "VToolPanel::slot_Snapshot start";
    emit signal_Snapshot();
}
void VToolPanel::slot_RotateClockWise()
{
	MSP_LOG_INFO << "VToolPanel::slot_RotateClockWise start";
	emit signal_RotateClockWise();
}
void VToolPanel::slot_CounterClockWise()
{
	MSP_LOG_INFO << "VToolPanel::slot_CounterClockWise start";
	emit signal_CounterClockWise();
}
//录制开始和结束槽函数
void VToolPanel::do_rec_Manage(bool recstart)
{
    //ace_int32 ret;
    MSP_LOG_INFO << "do_rec_Manage m_recstart:" << m_recstart;
    if(m_recstart)//录制停止触发
    {
        rec_start_button->setStyleSheet("QPushButton{border-image:url(" + m_strIconPath + "Btn_videorecord_N.png);background:transparent;}"
                                        "QPushButton:hover{border-image:url(" + m_strIconPath + "Btn_videorecord_H.png)}"
                                        "QPushButton:pressed{border-image:url(" + m_strIconPath + "Btn_videorecord_P.png)}"
                                        "QPushButton:!enabled{border-image:url(" + m_strIconPath + "Btn_videorecord_D.png)}"
                                        );
        
        emit signal_StopRec();
        m_recstart = false;
    }
    else//录制开始触发
	{
        long long freeSpaceMB = AppContext_T.GetDiskFreeSpaces("");
	    if (freeSpaceMB <= 1024) {
		    MSP_LOG_INFO << "[do_rec_Manage] The space size of disk is less 1024 MB";
            m_recstart = false;
            QMessageBox::warning(this, "Warning", "The disk space is less than 1 GB!");
		    return;
	    }

        rec_start_button->setStyleSheet("QPushButton{border-image:url(" + m_strIconPath + "Btn_videorecordstop_N.png);background:transparent;}"
                                        "QPushButton:hover{border-image:url(" + m_strIconPath + "Btn_videorecordstop_H.png)}"
                                        "QPushButton:pressed{border-image:url(" + m_strIconPath + "Btn_videorecordstop_P.png)}"
                                        "QPushButton:!enabled{border-image:url(" + m_strIconPath + "Btn_videorecord_D.png)}"
                                        );
        emit signal_StartRec();
        m_recstart = true;
    }
}

void VToolPanel::tooltipSetStart()
{
    rec_start_button->setToolTip(tr("recording start"));
}


void VToolPanel::tooltipSetStop()
{
    rec_start_button->setToolTip(tr("recording stop"));
}