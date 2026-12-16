#include "CustomPushButton.h"
#include <QApplication>

CCustomPushButton::CCustomPushButton(const QString& text,QWidget *parent) :
    QPushButton(parent),
    m_isMousePressed(false)
{
    m_showGreenPoint = HIDE;
    m_weatherCustomPaint = false;
    m_unreadMsgNum = 0;
    m_isDrawProgressBar = 0;
    m_isCancelDragHover = NORMAL_BUTTON;
    dragPosition = QPoint(0,0);
    m_strIconPath = QApplication::applicationDirPath() + "/res/icon/";
    this->setFocusPolicy(Qt::StrongFocus);
    this->setText(text);
    this->setStyleSheet("outline: none");   //DTS2018113001988
}
