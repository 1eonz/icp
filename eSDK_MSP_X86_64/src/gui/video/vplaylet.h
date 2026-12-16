#ifndef VPLAYLET_H
#define VPLAYLET_H

#include <QtOpenGL>
#include <QGLWidget>
#include <QWidget>
#include <memory>
//#include "mq/guievtnotifier.h"
//#include "resvideofrmbuf.h"
//#include "sdk/include/mediamanager.h"
//#include "vplaywindow.h"
//#include "Vfw.h"
//#include "customControls/Customdialog.h"

#define TITLE_BTN_WIDTH             16                                  //标题栏按钮以及label宽度
#define TITLE_BTN_HEIGHT            16                                  //标题栏按钮以及label高度
#define PTZ_SETTING_WIDTH           16                                  //云台其他设置label宽度
#define PTZ_SETTING_HEIGHT          16                                  //云台其他设置label高度
#define PTZ_DEFAULT_STEP            4                                   //云台默认步长
#define VIDEO_DRAW_OUTSIDE          4                                   //画视频外部多画的像素值
#define GIS_LOCATION_BTN_WIDTH      26                                  //GIS定位按钮宽度
#define GIS_LOCATION_BTN_HEIGHT     26                                  //GIS定位按钮高度
#define PTZ_OTHER_SETTING_XMOVE     -25                                 //弹出云台其他设置按钮的x移动位置
#define PTZ_OTHER_SETTING_YMOVE     -80                                 //弹出云台其他设置按钮的y移动位置
#define GIS_LOCATION_BTN_XMOVE      -25                                 //GIS定位按钮x移动位置
#define GIS_LOCATION_BTN_YMOVE      -52                                 //GIS定位按钮y移动位置
class QImage;
class QMouseEvent;
class ImageWrapper;
class VToolPanel;
class CCustomBackgroundWidget;
class CPtzWidget;
class CPtzPrePositionWidget;

class SubVideo : public QWidget
{
    Q_OBJECT
public:
    explicit SubVideo(QWidget *parent = 0);
    ~SubVideo();

     void setParentSize(QSize value);
     QSize getParentSize();

      bool swopVideoWin();
      void setResID(long long resID);
      void setResSt(VideoStateRef curresSt);
      void clearStat();
      void setBigWin(QLabel* bigWinBackground);
protected:
    void mousePressEvent(QMouseEvent *);
    void mouseMoveEvent(QMouseEvent *);
    void mouseReleaseEvent(QMouseEvent *);
    void mouseDoubleClickEvent ( QMouseEvent * e );

private:
    bool _move;
    QPoint _movePos;
    QSize  _parentSize;
    int _localwindisplaytype;
    long long _resID;
    VideoStateRef _resSt;
    QLabel* m_BigWinBackground;
};

class VPlaylet :public QWidget
{
    Q_OBJECT
public:
    explicit VPlaylet(QWidget *parent = 0, long long resID = 0);
    ~VPlaylet();

    void setResID(long long rid, VideoStateRef curresSt);

    long long getResID();

    void resetState();

    void DrawVideoImageDIB();
    void prePaint();
    void postPaint();

    void DrawLocalCameraVideoImageDIB();
    void preLocalCameraPaint();
    void postLocalCameraPaint();
    bool cursorInLocalVideoWin();
    bool isVideoDial();

    QSize getPicSize();

    int calcRenderRate(int cycle);
    int calcDrawRate(int cycle);
    bool GetFrameTimeSpanInfo(double& dblFrameAvgTimeSpan, uint& uiMaxFrameMSecs, uint& uiMinFrameMSecs);
    void UpdatePTZVisiable(long long rid);

    void setLocalVideoSize(const int width, const int height);

//    VToolPanel* getVtoolPanel()const {return m_pVtoolPanel;}
protected:
    //void paintGL ();
    //void paintOverlayGL();
    void paintEvent(QPaintEvent*);
    void resizeEvent ( QResizeEvent * event );
    void showEvent(QShowEvent* pEvent);
    void hideEvent(QHideEvent* pEvent);

    void enterEvent(QEvent *);
    void leaveEvent(QEvent *);
    void moveEvent(QMoveEvent *);
    bool event(QEvent *);
signals:
    void snapshotObtained(QPixmap *image, int rotateDirection);

private:
    void prepareUI();
    void prepareSlots();
    void prepareStyle();

    QRect calcTargetPaintRect(QSize imgsize, bool bRotateFlag=false, Qt::AspectRatioMode iRatioMode=Qt::KeepAspectRatio);
    QRect drawBackgroundRect(QSize imgsize);
    QRect calcSubTargetPaintRect();

    void ResizeWin ();
    void ShowVideoWin (bool bVideoWinShowFlag);

    void RefreshSTSVideoStatLog (void* pFrmTimeStatInfo);

    void DrawBackGroundImage (QPainter& painter);
    int  RotateDC(HDC hDc, Rotate_Type_t iRotateType, POINT ptCenter);
    void RestoreRotatedDC(HDC hDc, int iGraphicsMode);
    void setLabelName();
    //画背景图
    void drawBackgroundPixmap(QPainter& painter);

public slots:
    void OnVideoGridsNumChange(int);
    void UpdateTitleLabel(long long id, long long physicalID);

    void slot_setVideoIconException(long long resid, bool bException=true);

private slots:
    void popSnapshotWindow(QPixmap *snapshotImage, int rotateDirection);
private:
    long long _resID;
    long long _physicalID;

    ImageWrapper* _pic;
    ImageWrapper* sub_pic;

    int m_iVideoGridsNum;

    int stat_consumed;

    uint m_uiTFrameMSecs;                                                           //规定周期内解码到播放视频所有帧消耗的总时间，单位为毫秒(ms)
    uint m_uiTotalFrames;                                                           //规定周期内解码到播放视频总帧数
    uint m_uiMaxFrameMSecs;                                                         //规定周期内解码到播放视频帧消耗的最大时间，单位为毫秒(ms)
    uint m_uiMinFrameMSecs;                                                         //规定周期内解码到播放视频帧消耗的最效时间，单位为毫秒(ms)

    quint64 m_uiBegDateTimeSecs;

    Rotate_Type_t m_CuriRotateType;
    bool m_CuriRatioMode;
    QString m_strIconPath;

    QPixmap m_pixmapBGWhole;
    QPixmap m_pixmapBGSmall;

    QPixmap m_pixmapDraw;

    HDRAWDIB m_hDrawDIB;


    VideoStateRef _resSt;
    bool m_bOSFlag;                  // 操作系统类型标识：true----win; false----非win
    QLabel* m_labelBackground;
    QSize   m_CurVideoSize;
    QLabel* m_pLbIcon;
    QString BACKGROUND_COLOR;


    SubVideo* m_subWin;
    HDRAWDIB m_subhDrawDIB;
};


#endif // VPLAYLET_H
