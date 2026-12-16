#ifndef CUSTOMPUSHBUTTON_H
#define CUSTOMPUSHBUTTON_H

//#include "Customnofucusstyle.h"

#include <QPushButton>
#include <QPainter>
#include <QLabel>
#include <QBoxLayout>
#include <QImage>
#include <QPixmap>
typedef enum {
    HIDE,     //不显示
    CURLINE,   // 当前通话按钮
    MEETING   // 会议管理按钮
}GREENPOINT;

typedef enum {
    NORMAL_BUTTON,     //普通
    CANCEL_BUTTON,   // 取消录制按钮
    CANCEL_HOVER,   // 取消录制按钮悬浮
    RECORD_BUTTON,   //录制按钮
}CANCELSTATUS;

class CCustomPushButton : public QPushButton
{
    Q_OBJECT
public:
    explicit CCustomPushButton(const QString& text = "",QWidget *parent = 0);
//	    void setPaintEventMode(bool);
//    void setRTMessageNum(int);
//    int getRTMessageNum();
//    void isShowGreenPoint(int isshow);
//    void setDrawProgressBar(int bar);
//    void setDragHoverFlag(CANCELSTATUS flag);
//protected:
//    void focusOutEvent(QFocusEvent *);
//    void focusInEvent(QFocusEvent *);
//    void mousePressEvent(QMouseEvent *e);
//    void mouseReleaseEvent(QMouseEvent *e);
//    void mouseMoveEvent(QMouseEvent *e);
//    void leaveEvent (QEvent *e);
//    void paintEvent(QPaintEvent *e);
//    void dragEnterEvent(QDragEnterEvent *e);
//    void dropEvent(QDropEvent *e);
//signals:
//    void btnFocusLost();
//    void mouseLeave();
//    void mouseRelease();
//public slots:
//
//private:
//    void startDrag();

    bool m_isMousePressed;
    int m_isDrawProgressBar;
    CANCELSTATUS m_isCancelDragHover;
    QString m_strIconPath;
    QPoint dragPosition;
	bool m_weatherCustomPaint;
	int m_unreadMsgNum;
    int m_showGreenPoint;
};

#endif // CUSTOMPUSHBUTTON_H
