#ifndef VTOOLPANEL_H
#define VTOOLPANEL_H

#include <QWidget>
#include <QtGui>
#include <QThread>

#define VT_WIDTH_BT 18
#define VT_HEIGHT_BT 18
#define PTZ_FIX_W   210
#define PTZ_FIX_H   290

class QPushButton;
class CCustomBackgroundWidget;
class CCustomPushButton;
class VideoWindow;
class VToolPanel : public QWidget
{
    Q_OBJECT
public:
	explicit VToolPanel(long long resID, QWidget* parent = 0);
	void setWindowSize(int width, int height);
	void setCid(int cid);
	void setbuttonIDs(int ibuttonIDs);
	void init(int ibuttonIDs);
	void tooltipSetStart();
	void tooltipSetStop();
signals:
	void signal_Snapshot();
	void signal_StartRec();
	void signal_StopRec();
	void signal_StartRegionZoomIn();
	void signal_StopRegionZoomIn();
	void signal_RotateClockWise();
	void signal_CounterClockWise();
public slots:
    void do_rec_Manage(bool);
	void slot_Snapshot();
	void slot_RegionZoomIn(bool regionZoomInStart);
	void slot_RotateClockWise();
	void slot_CounterClockWise();
protected:

private:
   void initVarUI();
   void prepareUI();
   void prepareStyle();
   void prepareSlots();

   CCustomBackgroundWidget* m_pBackgroundWidget;               //背景图
   CCustomBackgroundWidget* m_pRoundWidget;
   CCustomPushButton* rec_start_button;                              //录像启动
   CCustomPushButton* rec_stop_button;                               //录像停止
   CCustomPushButton* hangup_button;                                 //视频挂断
   CCustomPushButton *snapshot_button;                          // 视频监控截图
   CCustomPushButton* m_pBtnRegionZoomIn;                               //区域放大
   CCustomPushButton *m_pBtnRotateClockwise;							//顺时针旋转
   CCustomPushButton *m_pBtnCounterClockwise;						//逆时针旋转
   QString m_strIconPath;

   long long m_resID;                                                 //资源绑定号
   bool m_bRatioModeFlag;                                       //纵横比标志  true: 未拉伸 false：拉伸
   VideoWindow* pVideoWindow;
   int	m_ibuttonIDs;						//用户选择使用那些功能键
   bool m_recstart;
};

#endif // VTOOLPANEL_H
