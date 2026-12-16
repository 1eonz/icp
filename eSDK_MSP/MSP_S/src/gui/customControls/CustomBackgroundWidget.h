#ifndef CUSTOMBACKGROUNDWIDGET_H
#define CUSTOMBACKGROUNDWIDGET_H

#include <QWidget>
typedef enum
{
    mainWindow,                     //主界面背景
    aboveToolBackground,            //工具栏背景
    panelBackground,                //面板背景
    npanelBackground,               //新面板背景
    headBackground,                 //tab工具栏背景
    toolBackground,                 //面板工具栏背景
    nToolBackground,               //新面板工具栏背景
    videotoolBackground,            //视频工具栏背景
    separetorBackground,            //横向分隔线
    dlgBackground,                  //对话框背景图
    videotitleBackground,           //视频状态栏背景图
    halfopacityBackground,          //半透明背景图
    tableTopManageBackground,       //正在通话背景图
    videoselectBackgruond			//选择视频背景图
}BackgroundType;

class CCustomBackgroundWidget : public QWidget
{
    Q_OBJECT
public:
    //explicit CCustomBackgroundWidget(BackgroundType type = mainWindow,QWidget *parent = 0); //bTypePaint:是否按照背景类型去画界面
    CCustomBackgroundWidget(BackgroundType type = mainWindow, QWidget* parent = 0); //bTypePaint:是否按照背景类型去画界面
    void setPaintAccordingType(bool btypePaint) { m_bTypePaint = btypePaint; update();}
protected:
    void paintEvent(QPaintEvent *);
signals:
    void setHideFlagSignal();
public slots:

protected:
	void drawBackgroundPixmap(QPainter& painter);
	bool event(QEvent* event);

    BackgroundType m_type;
	bool m_bTypePaint;
	bool	m_bPanelVisibleFlag;	//工具栏边框是否已经显示
    Qt::WindowFlags m_OriWindowFlags;   //原始的窗口标记
};

#endif // CUSTOMBACKGROUNDWIDGET_H
