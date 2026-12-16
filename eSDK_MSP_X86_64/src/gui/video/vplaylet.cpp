/********************************************************************
Copyright 2012,TD-Tech. Co., Ltd.
Filename:    vplaylet.cpp
Author:      Wu yu wei
Created:     2012/12/16 18:30
Description: 视频播放显示小窗格
*********************************************************************/

#include "logger.h"
#include "mq/guievtnotifier.h"
#include "mq/videoframedispatcher.h"
#include "vplaylet.h"
#include "vplaywindow.h"
#include "videoinfo.h"
#include "qdebug.h"
#include <QPainter>
#include <QImage>
#include <QLabel>
#include <QPixmap>
#include "util/uiutility.h"
#include "gui/mq/qt_mediamanager.h"
#include "Mmsystem.h"
#include "customControls/CustomBackgroundWidget.h"
#include "vtoolpanel.h"
#include "main/uicontext.h"
#include <QHBoxLayout>
#include "videoopmanager.h"
#include "appcontext.h"
#include "sdk/include/sdk_helper.h"
#include "sdk/util/helper.h"
#include "customControls/Ptzwidget.h"
#include "uiparameter.h"
#include "video/ptzctrlwidget.h"
#include "customControls/Ptzprepositionwidget.h"
#include "videosnapshot.h"

namespace {
    const QString BACKGROUND_COLOR_N = "#414141";
    const QString BACKGROUND_COLOR_H = "#121213";
    const QString BACKGROUND_COLOR_H_GIRL = "#5e7491"; //"#5e7491" color="#072343" color="#8290a0"
    const int MAXLENGTH = 40;
    const int MAX_NOR_LAVE_WIDTH = 180;
    const int MAX_EXC_LAVE_WIDTH = 300;
}
 SubVideo::SubVideo(QWidget *parent):
     QWidget(parent),
     _move(false),
     _localwindisplaytype(1),
     _resID(0),
     m_BigWinBackground(NULL)
{

 }
SubVideo::~SubVideo()
{

}

void SubVideo::setParentSize(QSize value)
{
   _parentSize = value;
}

QSize SubVideo::getParentSize()
{
    return _parentSize;
}

void SubVideo::mousePressEvent(QMouseEvent *event)
{
    if(this->underMouse()){
        _move = true;
        this->setUpdatesEnabled(false);
        _movePos = event->pos();
    }
    QWidget::mousePressEvent(event);
}

void SubVideo::clearStat()
{
   _move = false;
   this->setUpdatesEnabled(true);
}

 void SubVideo::setBigWin(QLabel* bigWinBackground)
 {
     m_BigWinBackground = bigWinBackground;
 }

void SubVideo::mouseMoveEvent(QMouseEvent *event)
{
    if(_move){
        QPoint curPos = pos() + event->pos() - _movePos;
        if(curPos.rx()>= 0 && curPos.ry()>=0 &&
                curPos.rx() + this->width() <= _parentSize.rwidth() && curPos.ry() + this->height() <= _parentSize.rheight()){
            this->move(curPos);
        }
    }
    QWidget::mouseMoveEvent(event);
}

void SubVideo::mouseReleaseEvent(QMouseEvent *event)
{
    if(_move){
        _move = false;
         this->setUpdatesEnabled(true);
    }
    QWidget::mouseReleaseEvent(event);
}

void SubVideo::setResID(long long resID)
{
    _resID = resID;
    return ;
}

void SubVideo::setResSt(VideoStateRef curresSt)
{
    _resSt = curresSt;
    return ;
}

void SubVideo::mouseDoubleClickEvent ( QMouseEvent * e )
{
    _localwindisplaytype = (_localwindisplaytype + 1) % 2;

    if(this->isHidden())
        return ;

    if(!_resSt || _resSt->_subType != 1)
        return ;

    QtMediaManager *mm = UIUtility::getQtMediaManager();
    if(NULL == mm)
    {
        return;
    }
    QtVideoRender *render = mm->getRender(_resID);
    if(!render){
        return;
    }
    render->setLocalWinDisplayType(_localwindisplaytype);

    render->clear_picbuf(NULL);
    render->localcamera_clear_picbuf(NULL);

    this->repaint();
    if(m_BigWinBackground)
        m_BigWinBackground->repaint();
}

VPlaylet::VPlaylet(QWidget *parent, long long resID) :
    QWidget(parent),
    _resID(resID),
    _pic(NULL),
    sub_pic(NULL),
    m_iVideoGridsNum(0),
    stat_consumed(0)
{
#if defined( WIN32 ) || defined( _WIN32 )
    m_bOSFlag = true;//true;//false;//true;
#elif
    m_bOSFlag = false;
#endif
    m_CuriRotateType = no_rotate;
    m_CuriRatioMode = true;

    m_uiTFrameMSecs = 0;    //规定周期内解码到播放视频所有帧消耗的总时间，单位为毫秒(ms)
    m_uiTotalFrames = 0;    //规定周期内解码到播放视频总帧数
    m_uiMaxFrameMSecs = 0;  //规定周期内解码到播放视频帧消耗的最大时间，单位为毫秒(ms)
    _physicalID = 0;
    m_uiMinFrameMSecs = 0xFFFFFFFF;//UINT_MAX;//0xFFFFFFFF;  //规定周期内解码到播放视频帧消耗的最效时间，单位为毫秒(ms)

    m_uiBegDateTimeSecs = get_cur_time(NULL);

    m_strIconPath = QApplication::applicationDirPath() + "/res/icon/";

    if(UIContext_T::instance()->isAdvancedSuite()){
        if(UIContext_T::instance()->getSkinStyle() == skinGirl){
            BACKGROUND_COLOR =  BACKGROUND_COLOR_H_GIRL;
        }else{
            BACKGROUND_COLOR =  BACKGROUND_COLOR_H;
        }
    }else{
        BACKGROUND_COLOR =  BACKGROUND_COLOR_N;
    }

    m_pixmapBGWhole = QPixmap(m_strIconPath + "playlet_bg.png");
    m_pixmapBGSmall = QPixmap(m_strIconPath + "playlet_bg_small.png");
    m_hDrawDIB = DrawDibOpen();
    m_subhDrawDIB = DrawDibOpen();
    prepareUI();
    prepareSlots();
    prepareStyle();
}

VPlaylet::~VPlaylet()
{
    DrawDibClose(m_hDrawDIB);
}

void VPlaylet::prepareUI()
{

    setMinimumSize(120, 120);
    this->setAttribute(Qt::WA_OpaquePaintEvent);

    m_strIconPath = QApplication::applicationDirPath() + "/res/icon/";

    m_labelBackground = new QLabel;

    QHBoxLayout * pHboxlayout = new QHBoxLayout;
    pHboxlayout->setContentsMargins(0,0,0,0);
    pHboxlayout->setSpacing(0);
    pHboxlayout->addWidget(m_labelBackground);

    m_pLbIcon = new QLabel;
    m_pLbIcon->setFixedSize(90,90);

    QVBoxLayout* pVboxlayout = new QVBoxLayout;
    pVboxlayout->setContentsMargins(0,0,0,0);
    pVboxlayout->setSpacing(0);
    pVboxlayout->addWidget(m_pLbIcon,0,Qt::AlignCenter);
    m_labelBackground->setLayout(pVboxlayout);

    this->setLayout(pHboxlayout);

    m_subWin = new SubVideo(m_labelBackground);
    m_subWin->setAttribute(Qt::WA_TranslucentBackground, true);
    m_subWin->setFocusPolicy(Qt::NoFocus);
    m_subWin->setStyleSheet("\QWidget{\
                                    background: rgb(44, 44, 45); \
                                    border: 1px solid #7c7c7c; \
                                }" );
   m_subWin->setGeometry(0,0, 150,150);
   m_subWin->setFixedSize(m_labelBackground->width()/5, m_labelBackground->height()*3/10);
   m_subWin->hide();
   m_subWin->setBigWin(m_labelBackground);
}

void VPlaylet::prepareSlots()
{
    //接收异常视频信号,设置异常图标
    connect(GUIEvtNotifier_T::instance(),SIGNAL(StopVideoForException(long long,bool)),this,SLOT(slot_setVideoIconException(long long,bool)));
    /* 监听视频轮询的切换信号 */
    connect(GUIEvtNotifier_T::instance(), SIGNAL(ResourceSwitched(long long,long long)), this, SLOT(UpdateTitleLabel(long long, long long)));

    connect(this, SIGNAL(snapshotObtained(QPixmap *, int)), this, SLOT(popSnapshotWindow(QPixmap *, int)), Qt::QueuedConnection);
}

void VPlaylet::UpdateTitleLabel(long long id , long long physicalID)
{
    if(getResID() != id)
        return;

    VideoPanel* curPanel = UIContext_T::instance()->getvideoPanel();
    if(curPanel == NULL || !curPanel->isVisible() || !UIContext_T::instance()->getCreateSuccess())
        return;

    if(0 == physicalID)
        return;

    QtMediaManager* mm = UIUtility::getQtMediaManager();
    if(mm == NULL || (! mm->isMultiResource(id)))
        return;

    long long oriphysicalID = _physicalID;
    _physicalID = physicalID;

    QLabel* titleLabel = curPanel->getTitleLabel();
    if(titleLabel == NULL)
        return;
    //DTS2018091211579
    if(titleLabel->text() == QString::number(id)+"("+QString::number(oriphysicalID)+")")
    {
        QString idNumber = QString::number(id);
        QString pscIdNumber = QString::number(physicalID);
        titleLabel->setToolTip(QString::number(id)+"("+QString::number(physicalID)+")");
        titleLabel->setText(idNumber + "("+ pscIdNumber + ")");
    }
}

void VPlaylet::prepareStyle()
{

    m_labelBackground->setStyleSheet("QWidget{background:"+BACKGROUND_COLOR+";border: none;}"
                        "QToolTip{color:black;border:none;background:white;}"
                        );
    m_pLbIcon->setStyleSheet("QLabel{border-image: url(" + m_strIconPath + "playlet_bg_small.png);background:transparent}");
}

//相应resizeEvent,重新初始化render： fix DTS2013091700827
void VPlaylet::resizeEvent ( QResizeEvent *   event )
{
    UBP_GUI_INFO("VPlaylet::resizeEvent");
    VideoPanel* curPanel = UIContext_T::instance()->getvideoPanel();

    if(0 == _resID)
    {
        QWidget::resizeEvent(event);
        return;
    }

    if(NULL == curPanel || !UIContext_T::instance()->getCreateSuccess())
    {
        QWidget::resizeEvent(event);
        return;
    }

//    if (UIContext_T::instance()->GetCurVideoFullScreenFlag())
//    {
//        UBP_GUI_INFO("resID " << _resID << " full screen video, ignore set attach");
//        QWidget::resizeEvent(event);
//        return;
//    }

//    if (qAbs(event->oldSize().width() - event->size().width()) <= 8 &&
//        qAbs(event->oldSize().height() - event->size().height()) <= 8)
//    {
//        UBP_GUI_INFO("trival vplaylet resize new width " << event->size().width() <<
//                     ", new height " << event->size().height() <<
//                     ", old width " << event->oldSize().width() <<
//                     ", old height " << event->oldSize().height());
//        QWidget::resizeEvent(event);
//    } else
//    {
        ResizeWin ();
//    }

    VToolPanel *m_pVtoolPanel = curPanel->getToolBar();
    if(_resID != m_pVtoolPanel->getresID())
        return;

    QPushButton *m_pBtnOtherSetting = curPanel->getPtzSetting();
    m_pBtnOtherSetting->move(QPoint(this->width() + PTZ_OTHER_SETTING_XMOVE, this->height() + PTZ_OTHER_SETTING_YMOVE)); //-26-3+4=-25, -27-26-3+4-28=-80

    if(curPanel->getGisLocationPushBtn() != NULL)
    {
        curPanel->getGisLocationPushBtn()->move(QPoint(this->width() + GIS_LOCATION_BTN_XMOVE, this->height() + GIS_LOCATION_BTN_YMOVE));
    }

    CCustomBackgroundWidget*   m_pVideoTitleBackground = curPanel->getTitleBar();
    m_pVideoTitleBackground->setFixedWidth(this->width());
    m_pVideoTitleBackground->move(QPoint(4,4));

    CCustomBackgroundWidget *m_pVideoBackground = curPanel->getVideoBackground();
    m_pVideoBackground->setFixedSize(this->width() + 8,this->height() + 8);
    m_pVideoBackground->move(this->mapToGlobal(QPoint(0, 0)) - QPoint(4,4));

    m_pVtoolPanel->setFixedWidth(this->width());
    m_pVtoolPanel->move(QPoint(4, this->height()-27+4));

    curPanel->getPtzWidget()->setVisible(false);
    curPanel->getVideoInfo()->setVisible(false);
    curPanel->getPtzSettingWidget()->setVisible(false);
    curPanel->getPreposition()->setVisible(false);


    QPoint topleftPoint = this->mapToGlobal(QPoint(0,0));
    QPoint bottomrightPoint = QPoint(topleftPoint.x() + this->width() ,topleftPoint.y() + this->height());
    if((topleftPoint.x() -1) <= QCursor::pos().x() && (topleftPoint.y() - 1) <= QCursor::pos().y()&& QCursor::pos().x() <= (bottomrightPoint.x() +1)  && QCursor::pos().y() <= (bottomrightPoint.y() +1))
    {
        m_pVideoTitleBackground->setVisible(true);
        curPanel->getToolBar()->setVisible(true);
        if(curPanel->getGisLocationPushBtn() != NULL)
        {
            if(UIContext_T::instance()->isShowVideoGisLocateButton())
            {
                curPanel->getGisLocationPushBtn()->setVisible(true);
            }
            else
            {
               curPanel->getGisLocationPushBtn()->setVisible(false);
            }
        }

        int ptz_value = UIContext_T::instance()->getPTZFlagFromMap(_resID);
        int ptzCap = UIUtility::getPtzCapByCameraId(_resID);
        UBP_GUI_INFO("VPlaylet::resizeEvent---> ptz value is " << ptz_value << ",ptzCap is " << ptzCap << ",resID is " << _resID);
        if((ptz_value == 0 || ptz_value == 1) &&
                (ptzCap != 0 || !ProvisionManager_T::instance()->isUserCapLevelSwitchOpen()))
        {
            m_pBtnOtherSetting->setVisible(true);//可以访问
            curPanel->getBtPreposition()->setVisible(true);
        }
        else
        {
            m_pBtnOtherSetting->setVisible(false);//不可访问
            curPanel->getBtPreposition()->setVisible(false);
        }
    }
    m_subWin->setFixedSize(this->width()/5, this->height()*3/10);
}

void VPlaylet::DrawLocalCameraVideoImageDIB()
{
    if(!isVideoDial())
        return ;

    QtMediaManager *mm = UIUtility::getQtMediaManager();
    if(NULL == mm)
    {
        return;
    }
    QtVideoRender *subrender = mm->getRender(_resID);
    if(!subrender){
       // UBP_GUI_INFO("local reader "<<__FUNCTION__<<" "<<__LINE__);
        return;
    }

    QtRenderControl *subrenderControl = subrender->renderControl;
    if(!subrenderControl){
        UBP_GUI_INFO("VPlaylet::DrawLocalCameraVideoImageDIB---> local reader "<<__FUNCTION__<<" "<<__LINE__);
        return;
    }

    sub_pic = subrender->localcamera_peek_picbuf();
    if(sub_pic == NULL || sub_pic->_rawdata == NULL || !sub_pic->done){
       // UBP_GUI_INFO("local reader "<<__FUNCTION__<<" "<<__LINE__);
        return ;
    }
    if(sub_pic->m_bImageValidFlag)
    {
        QRect subTarget = calcSubTargetPaintRect();
        HDC subhWinDc = m_subWin->getDC();

        LPBITMAPINFOHEADER psubBMPInfoHeader = (LPBITMAPINFOHEADER )(sub_pic->_rawdata + sizeof(BITMAPFILEHEADER));
        LPVOID psubBMPData = sub_pic->_rawdata + sizeof(BITMAPFILEHEADER) + sizeof(BITMAPINFOHEADER);

        BOOL ret = DrawDibDraw(m_subhDrawDIB, subhWinDc,
                               subTarget.left(), subTarget.top(), subTarget.width(), subTarget.height(),
                               psubBMPInfoHeader,
                               psubBMPData,
                               0, 0, sub_pic->w, sub_pic->h,
                               0);
        if (!ret)
        {
            UBP_GUI_ERROR("VPlaylet::DrawLocalCameraVideoImageDIB---> Failed to DrawDibDraw for " << _resID)
        }
        m_subWin->show();
        releaseDC(subhWinDc);
    }
    postLocalCameraPaint();

}

void VPlaylet::DrawVideoImageDIB()
{
    QtMediaManager *mm = UIUtility::getQtMediaManager();
    if(NULL == mm)
    {
        return;
    }
    QtVideoRender *render = mm->getRender(_resID);

    if(render == NULL)
        return;

    if(!isVideoDial())
        m_subWin->hide();

    QtRenderControl *renderControl = render->renderControl;
    if(renderControl == NULL)
        return;


    _pic = render->peek_picbuf();
    if(_pic == NULL || _pic->_rawdata == NULL || !_pic->done)
        return;

    if(_pic->m_bImageValidFlag)
    {
        //本帧视频图像有效
        Qt::AspectRatioMode iRatioMode = renderControl->m_iRatioMode;
        Rotate_Type_t iRotateType = renderControl->rotate_;
        m_CuriRatioMode = renderControl->m_iRatioMode == Qt::KeepAspectRatio;

        bool bRotateFlag = false;
        if(iRotateType == rotate_clockwise || iRotateType == rotate_anticlockwise)
        {
            //需要对位置坐标(rect)进行转换
            bRotateFlag = true;
        }

        //完成视频帧绘制，完成后计数自动加1
        QSize szVideoImage(_pic->w, _pic->h);
        QRect rcTarget = calcTargetPaintRect(szVideoImage, bRotateFlag, iRatioMode);


        if(rcTarget.size() != m_CurVideoSize)
        {
            UBP_GUI_INFO("VPlaylet::DrawVideoImageDIB---> m_CurVideoSize: (" << m_CurVideoSize.width() << ", " << m_CurVideoSize.height() <<
                         "), rcTarget: (" << rcTarget.width() << ", " << rcTarget.height() << ")" <<
                         ", _picture: (" << _pic->w << ", " << _pic->h << ")..._resID:"<< _resID);
            if(this->parent() != NULL)
            {
                VPlayWindow *curParent = (VPlayWindow*) this->parent();
                curParent->update();
            }
            update();
        }
        m_CurVideoSize = rcTarget.size();

        HDC hWinDC = m_labelBackground->getDC();

        POINT ptCenter;
        ptCenter.x = (LONG)((rcTarget.left() + rcTarget.right()) >> 1);
        ptCenter.y = (LONG)((rcTarget.top() + rcTarget.bottom()) >> 1);

        // 获取一个旋转过的Graphics对象
        int iGraphicsMode = RotateDC(hWinDC, iRotateType, ptCenter);
        m_CuriRotateType = iRotateType;
        LPBITMAPINFOHEADER pBMPInfoHeader = (LPBITMAPINFOHEADER )(_pic->_rawdata + sizeof(BITMAPFILEHEADER));
        LPVOID pBMPData = _pic->_rawdata + sizeof(BITMAPFILEHEADER) + sizeof(BITMAPINFOHEADER);

        //倒转且绘图区域的大小与pic的大小相同的时候，无图像
        if(renderControl->rotate_ == 2 && rcTarget.height() == _pic->h && rcTarget.width() == _pic->w)
        {
            rcTarget.setHeight(_pic->h+2);
        }
        if (render->getSnapshotRequested()) {
            render->setSnapshotRequest(false);
            uint dataLen = (_pic->w)*(_pic->h)*3 + sizeof(BITMAPINFOHEADER) + sizeof(BITMAPFILEHEADER);
            QPixmap *image = new QPixmap;
            bool loadRet = image->loadFromData(_pic->_rawdata, dataLen, "BMP");
            if (! loadRet)
                emit snapshotObtained(NULL, (int)renderControl->rotate_);
            else
                emit snapshotObtained(image, (int)renderControl->rotate_);
        }
        BOOL bDrawDibFlag = DrawDibDraw(m_hDrawDIB, hWinDC,
                                        rcTarget.left(), rcTarget.top(), rcTarget.width(), rcTarget.height(),
                                        pBMPInfoHeader,
                                        pBMPData,
                                        0, 0, _pic->w, _pic->h,
                                        0);
        if (!bDrawDibFlag)
        {
            UBP_GUI_WARN("VPlaylet::DrawVideoImageDIB---> Failed to DrawDibDraw for " << _resID)
        }
        //恢复坐标系状态
        RestoreRotatedDC(hWinDC, iGraphicsMode);

        releaseDC(hWinDC);

        stat_consumed++;

        //刷新视频统计信息并记录统计日志
        RefreshSTSVideoStatLog (&_pic->m_struFrmTimeStat);

        postPaint();
    }
    else
    {
        //本帧视频图像无效
        postPaint();
        UBP_GUI_WARN("VPlaylet::DrawVideoImageDIB---> Current video image is invalid for ISDN:" << _resID)
    }
}

void VPlaylet::paintEvent(QPaintEvent* e)
{
    QPainter painter(this);
    if(_resID == 0) // 清除缓存
    {
        DrawBackGroundImage (painter);
    }

    e->ignore();
}

void VPlaylet::showEvent ( QShowEvent*   /* pEvent*/ )
{
    UBP_GUI_INFO("VPlaylet::showEvent---> for ISDN:"<<_resID);
    update();
    if (0 >= _resID)
    {
        return;
    }

    ShowVideoWin (true);
}

void VPlaylet::hideEvent ( QHideEvent*   /*pEvent*/ )
{
    UBP_GUI_INFO("VPlaylet::hideEvent---> for ISDN:"<<_resID);
    if (0 >= _resID)
    {
        return;
    }

    ShowVideoWin (false);
}

void VPlaylet::moveEvent(QMoveEvent *e)
{
    return QWidget::moveEvent(e);
}

void VPlaylet::enterEvent(QEvent *e)
{
    UBP_GUI_INFO("VPlaylet::enterEvent---> for ISDN:"<<_resID);
    VideoPanel* curPanel = UIContext_T::instance()->getvideoPanel();
    if(NULL == curPanel || !UIContext_T::instance()->getCreateSuccess())
    {
        QWidget::enterEvent(e);
        return;
    }
    UIContext_T::instance()->startGetCursorPos(_resID);
    if(0 == _resID)
    {
        curPanel->setManageVisible(false);
        QWidget::enterEvent(e);
        return;
    }

    curPanel->getPtzSetting()->move(QPoint(this->width() + PTZ_OTHER_SETTING_XMOVE, this->height() + PTZ_OTHER_SETTING_YMOVE));
    if(curPanel->getGisLocationPushBtn() != NULL)
    {
        curPanel->getGisLocationPushBtn()->move(QPoint(this->width() + GIS_LOCATION_BTN_XMOVE, this->height() + GIS_LOCATION_BTN_YMOVE));
    }
    curPanel->getBtPreposition()->setVisible(true);

    CCustomBackgroundWidget *m_pVideoTitleBackground = curPanel->getTitleBar();
    if(m_pVideoTitleBackground != NULL)
    {
        m_pVideoTitleBackground->setFixedWidth(this->width());
        m_pVideoTitleBackground->move(QPoint(4,4));
    }

    QLabel *m_pTitle = curPanel->getTitleLabel();
    if(m_pTitle != NULL)
    {
        m_pTitle->setText("");
    }
    QtMediaManager* mm = UIUtility::getQtMediaManager();
    QtVideoRender* rnder = NULL;
    if (mm != NULL)
        rnder = mm->getRender(_resID);
    //DTS2018091211579
    QString resId = QString::number(_resID);


    if (_resSt->_sharedBy != 0) {
        if(m_pTitle != NULL)
        {
            QString shareById = QString::number(_resSt->_sharedBy);
            m_pTitle->setText(resId + "(" + shareById + ")");
            m_pTitle->setToolTip(QString::number(_resID) + "(" + QString::number(_resSt->_sharedBy) + ")");
        }
    }
    else if(mm != NULL && mm->isMultiResource(_resID) && _physicalID != 0)
    {
        if(m_pTitle != NULL)
        {
            QString physicalId = QString::number(_physicalID);
            m_pTitle->setText(resId + "(" + physicalId + ")");
            m_pTitle->setToolTip(QString::number(_resID)+"("+QString::number(_physicalID)+")");
        }
    }
    else
    {//视频源号显示

        setLabelName();
    }
    curPanel->setRecordingState(_resSt->_recording);

    VideoInformation *m_pVideoInfo = curPanel->getVideoInfo();
    VToolPanel* m_pVtoolPanel = curPanel->getToolBar();
	
    if(m_pVtoolPanel != NULL && _resID != m_pVtoolPanel->getresID())
    {
        if(m_pVideoInfo != NULL)
        {
            m_pVideoInfo->setVisible(false);
        }

        if(curPanel->getPtzWidget() != NULL)
        {
            curPanel->getPtzWidget()->setVisible(false);
        }
        if(curPanel->getPtzSettingWidget() != NULL)
        {
            curPanel->getPtzSettingWidget()->setVisible(false);
        }
        if(curPanel->getPtzSetting() != NULL)
        {
            curPanel->getPtzSetting()->setVisible(false);
        }
        if(curPanel->getPreposition() != NULL)
        {
            curPanel->getPreposition()->setVisible(false);
        }
        if(curPanel->getBtPreposition() != NULL)
        {
            curPanel->getBtPreposition()->setVisible(false);
        }
    }
    if(UIContext_T::instance()->getCursorHideFlag() && m_pVtoolPanel != NULL && (_resID == m_pVtoolPanel->getresID()))
    {
        return ;
    }

    if(m_pVtoolPanel != NULL)
    {
        m_pVtoolPanel->setFixedWidth(this->width());
        m_pVtoolPanel->move(QPoint(4, this->height()-27+4));
        m_pVtoolPanel->prepareSlots();
        m_pVtoolPanel->setresID(_resID,_resSt);
        if (rnder != NULL && rnder->renderControl != NULL)
        {
            m_pVtoolPanel->setRatioModeFlag(rnder->renderControl->m_iRatioMode == Qt::KeepAspectRatio);
        }
        else
        {
            m_pVtoolPanel->setRatioModeFlag(true);
        }
        m_pVtoolPanel->slot_BtnState();
    }

    if(curPanel->getPreposition() != NULL)
    {
        curPanel->getPreposition()->setResID(_resID);
    }

    if(curPanel->getVideoBackground()!= NULL)
    {

        curPanel->getVideoBackground()->setFixedSize(this->width() + 8,this->height() + 8);
        // DTS2017021014298 消除鼠标移动时的刷新问题
        curPanel->getVideoBackground()->update();
        curPanel->getVideoBackground()->move(this->mapToGlobal(QPoint(0, 0)) - QPoint(4,4));
        curPanel->getVideoBackground()->setVisible(true);
    }
    if(m_pVideoTitleBackground != NULL)
    {
        m_pVideoTitleBackground->setVisible(true);
    }
    if(m_pVtoolPanel != NULL)
    {
        m_pVtoolPanel->setVisible(true);
    }

    if(curPanel->getGisLocationPushBtn() != NULL)
    {
        if(UIContext_T::instance()->isShowVideoGisLocateButton())
        {
            curPanel->getGisLocationPushBtn()->setVisible(true);
        }
        else
        {
            curPanel->getGisLocationPushBtn()->setVisible(false);
        }
    }

    if(curPanel->isExceptionVideo(_resID))
    {
        if(curPanel->getBtPreposition() != NULL)
        {
            curPanel->getBtPreposition()->setVisible(false);
        }
        if(curPanel->getFailTip() != NULL)
        {
            curPanel->getFailTip()->setVisible(true);
        }
        if(curPanel->getOnwallTip() != NULL)
        {
            curPanel->getOnwallTip()->setVisible(false);
        }
        if(m_pTitle != NULL)
        {
            m_pTitle->setStyleSheet("QLabel{color:#ff0033}");
        }
        return;
    }
    else
    {
        if(curPanel->getBtPreposition() != NULL)
        {
            curPanel->getBtPreposition()->setVisible(true);
        }
        if(curPanel->getFailTip() != NULL)
        {
            curPanel->getFailTip()->setVisible(false);
        }
        if(curPanel->getOnwallTip() != NULL)
        {
            if(UIContext_T::instance()->getwallidFromOnWallRecoverMap(_resID))
            {
                curPanel->getOnwallTip()->setVisible(true);
            }
            else
            {
                curPanel->getOnwallTip()->setVisible(false);
            }
        }
        if(m_pTitle != NULL)
        {
            m_pTitle->setStyleSheet("QLabel{color:#c8c8c8}");
        }
    }

    int ptz_value = UIContext_T::instance()->getPTZFlagFromMap(_resID);
    int ptzCap = UIUtility::getPtzCapByCameraId(_resID);
    UBP_GUI_INFO("VPlaylet::enterEvent---> ptz value is " << ptz_value << ",ptzCap is " << ptzCap << ",resID is " << _resID
                 <<",isUserCapLevelSwitchOpen:"<<ProvisionManager_T::instance()->isUserCapLevelSwitchOpen());
    if((ptz_value == 0 || ptz_value == 1) &&
            (ptzCap != 0 || !ProvisionManager_T::instance()->isUserCapLevelSwitchOpen()) &&
            !curPanel->isExceptionVideo(_resID))
    {
        if(curPanel->getPtzSetting() != NULL)
        {
            curPanel->getPtzSetting()->setVisible(true);//可以访问
        }
        if(curPanel->getBtPreposition() != NULL)
        {
            curPanel->getBtPreposition()->setVisible(true);
        }
    }
    else
    {
        if(curPanel->getPtzSetting() != NULL)
        {
            curPanel->getPtzSetting()->setVisible(false);//不可访问
        }
        if(curPanel->getBtPreposition() != NULL)
        {
            curPanel->getBtPreposition()->setVisible(false);
        }
    }
}

void VPlaylet::leaveEvent(QEvent *e)
{
    UBP_GUI_INFO("VPlaylet::leaveEvent--->for ISDN:"<<_resID);
    if(0 == _resID)
    {
        QWidget::leaveEvent(e);
        return;
    }
}

void VPlaylet::setLabelName()
{
    VideoPanel* curPanel = UIContext_T::instance()->getvideoPanel();
    if(NULL == curPanel || !UIContext_T::instance()->getCreateSuccess())
    {
        return;
    }
    QLabel *m_pTitle = curPanel->getTitleLabel();
    if(m_pTitle == NULL)
    {
        return;
    }
    m_pTitle->setText("");

    QString strRes = QString::number(_resID);
    QString resId = QString::number(_resID);
    UserInfo * userInfo = ProvisionManager_T::instance()->getUserInfoClone(_resID);
    if(userInfo != NULL)
    {
        strRes = QString::fromStdString(userInfo->username) + "(" + QString::number(_resID) + ")";
        if(!curPanel->isExceptionVideo(_resID))
        {
            resId = UIUtility::geteElidedText(m_pTitle->font(), strRes, this->width() - MAX_NOR_LAVE_WIDTH);
        }
        else
        {
            resId = UIUtility::geteElidedText(m_pTitle->font(), strRes, this->width() - MAX_EXC_LAVE_WIDTH);
        }
    }
    strRes = UIUtility::getTooltipText(strRes);
    m_pTitle->setToolTip(strRes);
    m_pTitle->setText(resId);
}

void VPlaylet::OnVideoGridsNumChange(int iVideoGridsNum)
{
    m_iVideoGridsNum = iVideoGridsNum;
}

//注意： pre-paint和paintEvent之间尽量不要保存_pic,因为pre-paint和paintEvent不是一个原子操作
void VPlaylet::prePaint()
{
    _pic = NULL;
    QtMediaManager* mm = UIUtility::getQtMediaManager();
    if(NULL == mm)
    {
        return;
    }
    QtVideoRender* render = mm->getRender(_resID);
    if (NULL == render)
    {
        return;
    }

    ImageWrapper* img = render->peek_picbuf();
    if ((NULL == img) || (NULL == img->_rawdata) || (true != img->done))
    {
        if (render->getSnapshotRequested())
        {
            if (timeGetTime() - UIContext_T::instance()->snapshotTimestamp() >= 1600)
            {
                render->setSnapshotRequest(false);
                emit snapshotObtained(NULL, (int)no_rotate);
            }
        }
        return;
    }

    VideoStatistics_t struVideoStaInfo;
    bool bRetVal = SDK_Helper::getVideoStatistics(render->getPhysical(), struVideoStaInfo, false);
    if (true != bRetVal)
    {
        UBP_GUI_DEBUG("VPlaylet::prePaint--->Failed to get video framerate for ISDN:" << _resID << ", render = " << render << "when prepare paint.");
        return;
    }

    int iNewImagsNum = struVideoStaInfo.framerate;
    int iOldImagesNum = render->GetImagesNum ();
    int iDrawImagesNum = iNewImagsNum + (iOldImagesNum + 4)/5;//将缓冲区中已经延时的视频帧分开到不同周期中来绘制
    if (0 >= iNewImagsNum)
    {//帧率为0，缓冲区中的视频帧全部绘制完
        iDrawImagesNum = iOldImagesNum;
    }

    if (0 >= iDrawImagesNum)
    {//没有需要绘制的视频帧
        return;
    }

    quint64 uiPeriodMSecs = 1000/iDrawImagesNum;//视频帧动态绘制周期，单位ms
    quint64 uiCurDateTimeMSecs = get_cur_time(NULL);
    if (uiCurDateTimeMSecs < m_uiBegDateTimeSecs)
    {//时间异常
        m_uiBegDateTimeSecs = get_cur_time(NULL);
        UBP_GUI_DEBUG("VPlaylet::prePaint---> The time is abnormal for ISDN:" << _resID << ", render = " << render << " when prepare paint.");
        return;
    }

    quint64 uiOffSetMSecs = uiCurDateTimeMSecs - m_uiBegDateTimeSecs;
    if (uiOffSetMSecs < uiPeriodMSecs)
    {//未到视频帧绘制时间点
        return;
    }
    m_uiBegDateTimeSecs += uiPeriodMSecs;

    if (m_bOSFlag)
    {
        DrawVideoImageDIB();
    }
    else
    {
        update();
    }

}

void VPlaylet::postPaint()
{
    QtMediaManager* mm = UIUtility::getQtMediaManager();
    if(NULL == mm)
    {
        return;
    }
    QtVideoRender* render = mm->getRender(_resID);
    if (render!=NULL)			//render可能已经被del_render，查找返回空
        render->release_picbuf(NULL);
}

void  VPlaylet::preLocalCameraPaint()
{
    _pic = NULL;
    QtMediaManager* mm = UIUtility::getQtMediaManager();
    if(NULL == mm)
    {
        return;
    }
    QtVideoRender* render = mm->getRender(_resID);
    if (NULL == render)
    {
        return;
    }

    ImageWrapper* img = render->localcamera_peek_picbuf();
    if ((NULL == img) || (NULL == img->_rawdata) || (true != img->done))
    {
        return;
    }

    if (m_bOSFlag)
    {
        DrawLocalCameraVideoImageDIB();
    }
    else
    {
        update();
    }

    return ;
}

void  VPlaylet::postLocalCameraPaint()
{
    QtMediaManager* mm = UIUtility::getQtMediaManager();
    if(NULL == mm)
    {
        return;
    }
    QtVideoRender* render = mm->getRender(_resID);
    if (render!=NULL)			//render可能已经被del_render，查找返回空
        render->localcamera_release_picbuf(NULL);
}

bool VPlaylet::cursorInLocalVideoWin()
{
    bool result = false;
    if(!m_subWin->isHidden() && isVideoDial())
    {
        if(m_subWin->geometry().contains(m_labelBackground->mapFromGlobal(QCursor::pos())))
        {
            result = true;
        }
    }

    if(!result)
        m_subWin->clearStat();
    return result;
}

bool VPlaylet::isVideoDial()
{
    bool result = false;
   if(_resSt)
   {
       // UBP_GUI_INFO(" "<<__FUNCTION__<<" "<<__LINE__<<"resid "<<_resID<<" "<<_resSt->_subType);
       if(_resSt->_subType == 1)
       {
           result = true;
       }
   }
   return result;
}

void SaveSTSVideoStatLog (long long physicalResid, const void* time_stat)
{
    if (!time_stat)
    {
        return;
    }

    FrameTimeStat* pFrmTimeStat = (FrameTimeStat*)time_stat;

    UBP_STS_DEBUG("SaveSTSVideoStatLog---> Video statistic information, physical ISDN:"<<physicalResid<<
                  ", rtp_ts = "<<pFrmTimeStat->rtp_ts<<
                  ", rtp_recv = "<<pFrmTimeStat->rtp_recv<<
                  ", rtp_dequeue = "<<pFrmTimeStat->rtp_dequeue<<
                  ", got_picture = "<<pFrmTimeStat->got_picture<<
                  ", gui_display = "<<pFrmTimeStat->gui_enqueue);
}

int GetCurTimeSecs(struct timeval *pTimeVal)
{
    unsigned int uiMilliSeconds;

#if defined(_WIN32_WCE) || defined(WIN32)
#if defined(_WIN32_WCE)
    uiMilliSeconds = GetTickCount();
#else
    uiMilliSeconds = timeGetTime();
#endif
    pTimeVal->tv_sec  = uiMilliSeconds / 1000;
    pTimeVal->tv_usec = (uiMilliSeconds % 1000) * 1000;
#else
    gettimeofday(pTimeVal, NULL);
#endif

    return 0;
}

void VPlaylet::RefreshSTSVideoStatLog (void* pFrmTimeStatInfo)
{//刷新视频统计信息并记录统计日志
    FrameTimeStat struFrmTimeStat;
    UBP_SAFE_MEMMOVE_S (&struFrmTimeStat, sizeof(struFrmTimeStat), pFrmTimeStatInfo, sizeof(struFrmTimeStat));

    quint64 iTotalMSecs = get_cur_time(NULL);
    quint64 iRecvTimeMSecs = struFrmTimeStat.rtp_recv;
    uint uiFrameMSecs = iTotalMSecs - iRecvTimeMSecs;

    m_uiTFrameMSecs += uiFrameMSecs;    //规定周期内解码到播放视频所有帧消耗的总时间，单位为毫秒(ms)
    m_uiTotalFrames++;    //规定周期内解码到播放视频总帧数

    if (m_uiMaxFrameMSecs < uiFrameMSecs)
    {
        m_uiMaxFrameMSecs = uiFrameMSecs;  //规定周期内解码到播放视频帧消耗的最大时间，单位为毫秒(ms)
    }
    if (m_uiMinFrameMSecs > uiFrameMSecs)
    {
        m_uiMinFrameMSecs = uiFrameMSecs;  //规定周期内解码到播放视频帧消耗的最效时间，单位为毫秒(ms)
    }
    struFrmTimeStat.gui_enqueue = iTotalMSecs;

    SaveSTSVideoStatLog (_resID, &struFrmTimeStat);
}

void VPlaylet::DrawBackGroundImage (QPainter& painter)
{//画背景图片，效率更好
    drawBackgroundPixmap(painter);

    painter.setPen(Qt::NoPen);

        painter.setBrush(QBrush(QColor(BACKGROUND_COLOR)));


    painter.drawRect(4, 4, this->width() - 8, this->height() - 8);

    QRect rcDrawRect;

    if (1 == m_iVideoGridsNum)
    {
        rcDrawRect = drawBackgroundRect(m_pixmapBGWhole.size());
        painter.drawPixmap(rcDrawRect, m_pixmapBGWhole);
    }
    else
    {
        rcDrawRect = drawBackgroundRect(m_pixmapBGSmall.size());
        painter.drawPixmap(rcDrawRect, m_pixmapBGSmall);
    }
}

// 将DC旋转一定的角度
int VPlaylet::RotateDC(HDC hDc, Rotate_Type_t iRotateType, POINT ptCenter)
{
    if(iRotateType != m_CuriRotateType)
    {
        if(NULL != this->parent())
        {
            VPlayWindow* curParent = (VPlayWindow*) this->parent();
            curParent->update();
        }
        update();
    }
    int iGraphicsMode = SetGraphicsMode(hDc, GM_ADVANCED);//GM_ADVANCED is necessary for ModifyWorldTransform

    XFORM struXForm;

    bool bRotateFlag = true;
    switch(iRotateType)
    {
    case rotate_clockwise:
        struXForm.eM11 = 0.0;
        struXForm.eM12 = 1.0;
        struXForm.eM21 = -1.0;
        struXForm.eM22 = 0.0;
        struXForm.eDx = (float)(ptCenter.x + ptCenter.y);
        struXForm.eDy = (float)(ptCenter.y - ptCenter.x);
        break;

    case rotate_flip:
        struXForm.eM11 = -1.0;
        struXForm.eM12 = 0.0;
        struXForm.eM21 = 0.0;
        struXForm.eM22 = -1.0;
        struXForm.eDx = (float)(ptCenter.x + ptCenter.x);
        struXForm.eDy = (float)(ptCenter.y + ptCenter.y);
        break;

    case rotate_anticlockwise:
        struXForm.eM11 = 0.0;
        struXForm.eM12 = -1.0;
        struXForm.eM21 = 1.0;
        struXForm.eM22 = 0.0;
        struXForm.eDx = (float)(ptCenter.x - ptCenter.y);
        struXForm.eDy = (float)(ptCenter.y + ptCenter.x);
        break;

    default:
        struXForm.eM11 = 1.0;
        struXForm.eM12 = 0.0;
        struXForm.eM21 = 0.0;
        struXForm.eM22 = 1.0;
        struXForm.eDx = 0.0;
        struXForm.eDy = 0.0;
        bRotateFlag = false;
        break;
    }

    if (bRotateFlag)
    {
        ModifyWorldTransform(hDc, &struXForm, MWT_RIGHTMULTIPLY);
    }

    return iGraphicsMode;
}

// 恢复旋转过的DC
void VPlaylet::RestoreRotatedDC(HDC hDc, int iGraphicsMode)
{
    XFORM struXForm;

    struXForm.eM11 = 1.0;
    struXForm.eM12 = 0.0;
    struXForm.eM21 = 0.0;
    struXForm.eM22 = 1.0;
    struXForm.eDx  = 0.0;
    struXForm.eDy  = 0.0;

    SetWorldTransform(hDc, &struXForm);
    SetGraphicsMode(hDc, iGraphicsMode);
}

void VPlaylet::resetState()
{
    _resID = 0;
    m_CuriRatioMode = true;
    VideoPanel* curPanel = UIContext_T::instance()->getvideoPanel();
    if(NULL != curPanel)
    {
        curPanel->setManageVisible(false);
    }
    //并清空当前图片, fix DTS2013061704011
    _pic=NULL;
    stat_consumed = 0;
    this->setUpdatesEnabled(true);
    update();


    m_labelBackground->setStyleSheet("QWidget{background:"+BACKGROUND_COLOR+";border: none;}"
                        "QToolTip{color:black;border:none;background:white;}"
                        );
    m_pLbIcon->setStyleSheet("QLabel{border-image: url(" + m_strIconPath + "playlet_bg_small.png);background:transparent}");
    m_pLbIcon->setVisible(true);

}

void VPlaylet::setResID(long long rid,VideoStateRef curresSt)
{
    _resID = rid;
    m_uiBegDateTimeSecs = get_cur_time(NULL);
    _resSt = curresSt;
    m_subWin->setResID(_resID);
    m_subWin->setResSt(curresSt);
    VideoPanel* curPanel = UIContext_T::instance()->getvideoPanel();
    if(NULL == curPanel || !UIContext_T::instance()->getCreateSuccess() /*|| !curPanel->isVisible()*/)
    {
        return;
    }
    if(0LL == _resID)
    {
        return;
    }
    VideoStateRef st = VPlayWindow::assignVideoState(_resID);
    _resSt = st;
    UBP_GUI_INFO("VPlaylet::setResID---> setresID:"<<_resID);
    QPoint topleftPoint = this->mapToGlobal(QPoint(0,0));
    QPoint bottomrightPoint = QPoint(topleftPoint.x() + this->width() ,topleftPoint.y() + this->height());

    if((topleftPoint.x() -1) <= QCursor::pos().x() && (topleftPoint.y() - 1) <= QCursor::pos().y()&& QCursor::pos().x() <= (bottomrightPoint.x() +1)  && QCursor::pos().y() <= (bottomrightPoint.y() +1))
    {
        curPanel->getPtzSetting()->move(QPoint(this->width() + PTZ_OTHER_SETTING_XMOVE, this->height() + PTZ_OTHER_SETTING_YMOVE));
        if(curPanel->getGisLocationPushBtn() != NULL)
        {
            curPanel->getGisLocationPushBtn()->move(QPoint(this->width() + GIS_LOCATION_BTN_XMOVE, this->height() + GIS_LOCATION_BTN_YMOVE));
        }
        curPanel->getTitleBar()->setFixedWidth(this->width());
        curPanel->getTitleBar()->move(QPoint(4,4));

        QString titleText = QString::number(_resID);
        QString titileTips = titleText;
        UBP_GUI_INFO("VPlaylet::setResID---> video share from user id: " << _resSt->_sharedBy);

        QtMediaManager* mm= UIUtility::getQtMediaManager();
        QtVideoRender* rnder = NULL;
        if (mm != NULL)
            rnder = mm->getRender(_resID);
        if (_resSt->_sharedBy != 0)
        {       // 群组视频分享
            titleText += "(" + QString::number(_resSt->_sharedBy) + ")";
            titileTips =  titleText;
        } else
        {
            if (mm != NULL && mm->isMultiResource(_resID))
            {
                if (rnder != NULL){
                    _physicalID = rnder->getPhysical();
                 titleText += "(" + QString::number(_physicalID) + ")";
                 titileTips =  titleText;
                }
            }
            else
            {
                UserInfo * userInfo = ProvisionManager_T::instance()->getUserInfoClone(_resID);
                if(userInfo != NULL)
                {
                    QString usernameId = QString::fromStdString(userInfo->username);
                    if(usernameId.length() > MAXLENGTH)
                        usernameId = usernameId.left(MAXLENGTH) + "...";
                    titleText =usernameId +"(" + QString::number(_resID)+ ")";
                    titileTips =  QString::fromStdString(userInfo->username) + "(" + QString::number(_resID)+ ")";
                }
            }
        }
        curPanel->getTitleLabel()->setText(titleText);
        QString strRes = UIUtility::getTooltipText(titileTips);
        curPanel->getTitleLabel()->setToolTip(strRes);
        curPanel->setRecordingState(_resSt->_recording);

        VToolPanel *m_pVtoolPanel = curPanel->getToolBar();
        m_pVtoolPanel->setFixedWidth(this->width());
        m_pVtoolPanel->move(QPoint(4, this->height()-27+4));
        m_pVtoolPanel->prepareSlots();
        m_pVtoolPanel->setresID(_resID,_resSt);
        if (rnder != NULL && rnder->renderControl != NULL)
            m_pVtoolPanel->setRatioModeFlag(rnder->renderControl->m_iRatioMode == Qt::KeepAspectRatio);
        else
            m_pVtoolPanel->setRatioModeFlag(true);
        m_pVtoolPanel->slot_BtnState();
        curPanel->getPreposition()->setResID(_resID);

        UpdatePTZVisiable(_resID);
        curPanel->getVideoBackground()->setVisible(true);
        curPanel->getVideoBackground()->setFixedSize(this->width() + 8,this->height() + 8);
        curPanel->getVideoBackground()->move(this->mapToGlobal(QPoint(0, 0)) - QPoint(4,4));
        }
    m_labelBackground->setStyleSheet("QWidget{background:"+BACKGROUND_COLOR+";border: none}");
    m_pLbIcon->setVisible(false);
    m_subWin->hide();
}

void VPlaylet::setLocalVideoSize(const int width, const int height)
{
    QSize lastSize = m_subWin->getParentSize();
    int x = 0;
    int y = 0;

    if(lastSize.width() > 0)
        x = (m_subWin->x()*(width*100/lastSize.width()))/100;
    if(lastSize.height() > 0)
        y = (m_subWin->y()*(height*100/lastSize.height()))/100;

    m_subWin->setFixedSize(width/5, height*3/10);
    m_subWin->move(QPoint(x,y));
    m_subWin->setParentSize(QSize(width, height));
    return ;
}

void VPlaylet::UpdatePTZVisiable(long long rid)
{
    VideoPanel* curPanel = UIContext_T::instance()->getvideoPanel();
    if(NULL == curPanel || !UIContext_T::instance()->getCreateSuccess() || !curPanel->isVisible())
    {
        return;
    }
    if(0LL == rid)
    {
        return;
    }
    if(_resID != rid)
    {
        return;
    }
    VToolPanel *m_pVtoolPanel = curPanel->getToolBar();
    QPoint topleftPoint = this->mapToGlobal(QPoint(0,0));
    QPoint bottomrightPoint = QPoint(topleftPoint.x() + this->width() ,topleftPoint.y() + this->height());
    if((topleftPoint.x() -1) <= QCursor::pos().x() && (topleftPoint.y() - 1) <= QCursor::pos().y()&& QCursor::pos().x() <= (bottomrightPoint.x() +1)  && QCursor::pos().y() <= (bottomrightPoint.y() +1))
    {
        curPanel->getTitleBar()->setVisible(true);
        m_pVtoolPanel->setVisible(true);
        if(curPanel->getGisLocationPushBtn() != NULL)
        {
            if(UIContext_T::instance()->isShowVideoGisLocateButton())
            {
                curPanel->getGisLocationPushBtn()->setVisible(true);
            }
            else
            {
                curPanel->getGisLocationPushBtn()->setVisible(false);
            }
        }

        UIContext_T::instance()->startGetCursorPos(_resID);//解决拖动进入时未开始计时问题
        int ptz_value = UIContext_T::instance()->getPTZFlagFromMap(rid);
        int ptzCap = UIUtility::getPtzCapByCameraId(rid);
        UBP_GUI_INFO("VPlaylet::UpdatePTZVisiable--->ptz value is " << ptz_value << ",ptzCap is " << ptzCap << ",resID is " << rid);
        if((ptz_value == 0 || ptz_value == 1) &&
                (ptzCap != 0 || !ProvisionManager_T::instance()->isUserCapLevelSwitchOpen()))
        {
            curPanel->getPtzSetting()->setVisible(true);//可以访问
            curPanel->getBtPreposition()->setVisible(true);
        }
        else
        {
            curPanel->getPtzSetting()->setVisible(false);//不可访问
            curPanel->getBtPreposition()->setVisible(false);
        }
    }
}

long long VPlaylet::getResID()
{
    return _resID;
}

QRect VPlaylet::calcSubTargetPaintRect()
{
    int leftX = m_subWin->rect().left();
    int leftY = m_subWin->rect().top();
    int iheight = m_subWin->height();
    int iwidth = m_subWin->width();

    return QRect(leftX, leftY, iwidth, iheight);
}

QRect VPlaylet::calcTargetPaintRect(QSize imgsize, bool bRotateFlag, Qt::AspectRatioMode iRatioMode)
{
    //先旋转图像本身，获取旋转后的坐标
    if (bRotateFlag)
    {
	    int iImageWidth  = imgsize.width();
        int iImageHeight = imgsize.height();
        imgsize.setWidth(iImageHeight);
        imgsize.setHeight(iImageWidth);
    }

    //将旋转后图像缩放到显示区域，获取到正确的目标坐标
    QSize szNewSize = QtVideoRender::scale(imgsize, size(), iRatioMode);
    int iNewWidth  = szNewSize.width();
    int iNewHeight = szNewSize.height();
	
	if (bRotateFlag)
	{
        int temp = iNewWidth;
		iNewWidth = iNewHeight;
		iNewHeight = temp;
	}

    int iLeftX = rect().left() + ((width() - iNewWidth) >> 1);
    int iTopY  = rect().top() + ((height() - iNewHeight) >> 1);

    return QRect(iLeftX, iTopY, iNewWidth, iNewHeight);
}

QRect VPlaylet::drawBackgroundRect(QSize imgsize)
{
    //以下代码为计算并保持宽高比， 为保持效率拒绝拷贝不直接使用QImage::scaled(),
    QSize s = rect().size();
    QSize newSize = imgsize;
    newSize.rwidth() = qMax(newSize.width(), 1);
    newSize.rheight() = qMax(newSize.height(), 1);
    int leftx =(s.width() - newSize.width()) / 2;
    int topy = (s.height() - newSize.height()) / 2;
    QRect rectTarget(leftx ,topy, newSize.width(), newSize.height());

    return rectTarget;
}

QSize VPlaylet::getPicSize()
{
    QSize picSize(0,0);

    if (0 == _resID)
    {
        return picSize;
    }

    QtMediaManager* mm = UIUtility::getQtMediaManager();
    if(NULL == mm)
    {
        return picSize;
    }
    QtVideoRender* render = mm->getRender(_resID);
    if (!render)
    {
        return picSize;
    }

    return render->getPicSize();
}

//计算帧画图速率，也就是roque_buf的输出速率
int VPlaylet::calcDrawRate(int cycle)
{
    int frames=stat_consumed;
    stat_consumed=0;

    return frames/cycle;
}

//计算帧生成速率，也就是roque_buf的输入速率
int VPlaylet::calcRenderRate(int cycle)
{
    QtMediaManager* mm = UIUtility::getQtMediaManager();
    if(NULL == mm)
    {
        return 0;
    }
    QtVideoRender* render = mm->getRender(_resID);
    if (!render)
    {
        return 0;
    }

    int frames = render->restartRenderStat();
    return frames/cycle;
}

bool VPlaylet::GetFrameTimeSpanInfo(double& dblFrameAvgTimeSpan, uint& uiMaxFrameMSecs, uint& uiMinFrameMSecs)
{
    bool bRetFlag = false;

    uint uiTFrameMSecs   = m_uiTFrameMSecs;
    uint uiTotalFrameNum = m_uiTotalFrames;

    m_uiTFrameMSecs = 0;    //规定周期内解码到播放视频所有帧消耗的总时间，单位为毫秒(ms)
    m_uiTotalFrames = 0;    //规定周期内解码到播放视频总帧数

    dblFrameAvgTimeSpan = 0.0;
    if (0 < uiTotalFrameNum)
    {
        dblFrameAvgTimeSpan = ((double)uiTFrameMSecs/(double)uiTotalFrameNum);

        uiMaxFrameMSecs = m_uiMaxFrameMSecs;
        uiMinFrameMSecs = m_uiMinFrameMSecs;

        bRetFlag = true;
    }

    m_uiMaxFrameMSecs = 0;  //规定周期内解码到播放视频帧消耗的最大时间，单位为毫秒(ms)
    m_uiMinFrameMSecs = 0xFFFFFFFF;//UINT_MAX;//0xFFFFFFFF;  //规定周期内解码到播放视频帧消耗的最效时间，单位为毫秒(ms)

    return bRetFlag;
}

void VPlaylet::ResizeWin ()
{
    QtMediaManager* mm = UIUtility::getQtMediaManager();
    if(NULL == mm)
    {
        return;
    }
    QtVideoRender* render = mm->getRender(_resID);
    UBP_GUI_INFO("VPlaylet::ResizeWin---> NULL == render is :" << (NULL == render));
    if (NULL == render)
    {
        return;
    }

    UBP_GUI_DEBUG("VPlaylet::ResizeWin---> video window is resized for ISDN:" << _resID << ",");
    //DTS2017081602682
    VideoPanel* videoPanel = UIContext_T::instance()->getvideoPanel();
    QSize szDrawArea = videoPanel->aveItemSize(rect().size());
    int iWidth  = szDrawArea.width();
    int iHeight = szDrawArea.height();

    render->setAttached(false);
    render->setDrawSize(QSize(iWidth/2 * 2, iHeight/2 * 2));   //设置绘图区间大小
    if ((0 < iWidth) && (0 < iHeight))
    {
        render->setAttached(true);
    } else
    {//最小化时不绘制并清空缓冲区，等最大化时再开放缓冲区
        UBP_GUI_DEBUG("VPlaylet::resizeEvent: video window is minisized for ISDN:" << _resID<<",");
    }
    setLabelName();
}

void VPlaylet::ShowVideoWin (bool bVideoWinShowFlag)
{
    QtMediaManager* mm = UIUtility::getQtMediaManager();
    if(NULL == mm)
    {
        return;
    }
    QtVideoRender* render = mm->getRender(_resID);
    if (render == NULL)
        return;

    render->setAttached(bVideoWinShowFlag);
}

void VPlaylet::drawBackgroundPixmap(QPainter &painter)
{
    const QString iconPath = QApplication::applicationDirPath() + "/res/icon/";
    int size = 4;
    painter.drawPixmap(0,0,size,size,QPixmap(iconPath+ "default_bg_top_left.png"));
    painter.drawPixmap(size,0,this->width()-2*size,size,QPixmap(iconPath+ "default_bg_top_middle.png"));
    painter.drawPixmap(this->width()-size,0,size,size,QPixmap(iconPath+ "default_bg_top_right.png"));
    painter.drawPixmap(0,size,size,this->height()-2*size,QPixmap(iconPath+ "default_bg_centre_left.png"));
    painter.drawPixmap(0,this->height()-size,size,size,QPixmap(iconPath+ "default_bg_down_left.png"));
    painter.drawPixmap(size,this->height()-size,this->width()-2*size,size,QPixmap(iconPath+ "default_bg_down_middle.png"));
    painter.drawPixmap(this->width()-size,this->height()-size,size,size,QPixmap(iconPath+ "default_bg_down_right.png"));
    painter.drawPixmap(this->width()-size,size,size,this->height()-2*size,QPixmap(iconPath+ "default_bg_centre_right.png"));
}

//接到异常视频信号，设置图标playlet_ep_small.png
void VPlaylet::slot_setVideoIconException(long long resid,bool bException)
{
    if (!bException && _resID == resid)    //异常恢复
    {
        m_pLbIcon->setVisible(false);
        return;
    }

    //异常发生
    if(bException && _resID == resid)
    {
        _pic=NULL;
        stat_consumed = 0;
        this->setUpdatesEnabled(true);
        update();

        m_labelBackground->setStyleSheet("QWidget{background:"+BACKGROUND_COLOR+"border: none;}"
                            "QToolTip{color:black;border:none;background:white;}"
                            );


        m_pLbIcon->setStyleSheet("QLabel{border-image: url(" + m_strIconPath + "playlet_ep_small.png);background:transparent}");
        m_pLbIcon->setVisible(true);
    }
}
bool VPlaylet::event(QEvent *event)
{
    switch(event->type())
    {
        case QEvent::HoverEnter:
        case QEvent::HoverLeave:
        case QEvent::WindowActivate://shengaijun,DTS2015021505839
        case QEvent::WindowDeactivate:
        case QEvent::MouseButtonPress:
        case QEvent::MouseButtonRelease:
        case QEvent::Paint:
        case QEvent::WindowBlocked:
            if(m_bOSFlag)
                return false;
            else
                return QWidget::event(event);
        default:
            return QWidget::event(event);
    }
}

void VPlaylet::popSnapshotWindow(QPixmap *image, int rotateDirection)
{
    if (image == NULL) {
        UIUtility::Warning(tr("snapshot is not available now"));
        return;
    }
    if (VideoSnapshot::GetCurrentCount() >= 1)
    {
        UIUtility::Warning(tr("snapshot already presents"));
        delete image;
        return;
    }
    QPixmap im(*image);
    QTransform transform;
    if (rotateDirection == (int)rotate_flip)
    {
        transform.translate(0, 0);
        transform.rotate(180);
        transform.scale(1.0, 1.0);
        im = image->transformed(transform);
    } else if (rotateDirection == (int)rotate_clockwise)
    {
        int h = image->height();
        int w = image->width();
        transform.translate(0, 0);
        transform.rotate(90);
        transform.scale(1.0 * h / w, 1.0 * h / w);
        im = image->transformed(transform);
    } else if (rotateDirection == (int)rotate_anticlockwise)
    {
        int h = image->height();
        int w = image->width();
        transform.translate(0, 0);
        transform.rotate(270);
        transform.scale(1.0 * h / w, 1.0 * h / w);
        im = image->transformed(transform);
    }

    VideoSnapshot *snapDialog = new VideoSnapshot(_resID, im, UIContext_T::instance()->getDialogLayoutWindow());
    snapDialog->setAttribute(Qt::WA_DeleteOnClose, true);
    snapDialog->show();

    delete image;
}
