#include "CustomPushButton.h"
#include <QApplication>
//#include "Customnofucusstyle.h"
//#include "util/uiutility.h"
//#include "logger.h"
//#include "main/uicontext.h"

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

//void CCustomPushButton::focusOutEvent(QFocusEvent *event)
//{
//    UBP_GUI_DEBUG("CCustomPushButton::focusOutEvent m_isMousePressed = "<< m_isMousePressed);
//    
//    if(m_isMousePressed)
//    {
//        QPushButton::released();
//        m_isMousePressed = false;
//    }
//
//    emit btnFocusLost(); //DTS2016012203714
//
//    QPushButton::focusOutEvent(event);
//}
//void CCustomPushButton::focusInEvent(QFocusEvent *event)
//{
//    QPushButton::focusOutEvent(event);
//    //QPushButton::focusInEvent(event);
//}
//
//void CCustomPushButton::mousePressEvent(QMouseEvent *e)
//{
//     m_isMousePressed = true;
//    if(e->button() == Qt::LeftButton)
//    {
//        dragPosition = e->pos();
//    }
//    QPushButton::mousePressEvent(e);
//}
//
//void CCustomPushButton::mouseReleaseEvent(QMouseEvent *e)
//{
//    if(m_isCancelDragHover == RECORD_BUTTON && m_isMousePressed && e->button() == Qt::LeftButton)
//    {
//        emit(mouseRelease());
//    }
//    m_isMousePressed = false;
//    QPushButton::mouseReleaseEvent(e);
//}
//
//void CCustomPushButton::mouseMoveEvent(QMouseEvent *e)
//{
//    if(m_isCancelDragHover == RECORD_BUTTON)
//    {
//        if (e->buttons() & Qt::LeftButton) {
//            int distance = (e->pos() - dragPosition).manhattanLength();
//            if (distance >= QApplication::startDragDistance())
//            {
//                startDrag();
//                return;
//            }
//        }
//    }
//    if(this->isDown())
//    {
//        QPushButton::mouseMoveEvent(e);
//    }
//    else
//    {
//        e->ignore();
//    }
//}
//
//void CCustomPushButton::leaveEvent(QEvent *e)
//{
//    emit(mouseLeave());
//    QPushButton::leaveEvent(e);
//}
//
//void CCustomPushButton::dragEnterEvent(QDragEnterEvent *e)
//{
//    if(m_isCancelDragHover == RECORD_BUTTON)
//    {
//        const QMimeData* mimeData = e->mimeData();
//        if(mimeData != NULL && mimeData->hasText())
//        {
//            QString text = mimeData->text();
//            if(text.startsWith("RecordVoiceMsg"))
//            {
//                e->accept();
//            }
//        }
//    }
//    QPushButton::dragEnterEvent(e);
//}
//
//void CCustomPushButton::dropEvent(QDropEvent *e)
//{
//    if(m_isCancelDragHover == CANCEL_HOVER)
//    {
//        const QMimeData* mimeData = e->mimeData();
//        if(mimeData != NULL && mimeData->hasText())
//        {
//            QString text = mimeData->text();
//            if(text.startsWith("RecordVoiceMsg"))
//            {
//                e->setDropAction(Qt::MoveAction);
//                e->accept();
//                GUIEvtNotifier_T::instance()->notifCancelSendVoiceMsg();
//                return;
//            }
//        }
//    }
//    else if(m_isCancelDragHover == RECORD_BUTTON || m_isCancelDragHover == CANCEL_BUTTON)
//    {
//        const QMimeData* mimeData = e->mimeData();
//        if(mimeData != NULL && mimeData->hasText())
//        {
//            QString text = mimeData->text();
//            if(text.startsWith("RecordVoiceMsg"))
//            {
//                e->setDropAction(Qt::MoveAction);
//                e->accept();
//                GUIEvtNotifier_T::instance()->notifSendVoiceMsg();
//                return;
//            }
//        }
//    }
//    QPushButton::dropEvent(e);
//}
//
//void CCustomPushButton::paintEvent(QPaintEvent *e)
//{
//    if(m_isDrawProgressBar > 0)
//    {
//        QPushButton::paintEvent(e);
//        QPainter painter(this);
//        QRect rt = this->rect();
//        QRectF circle = QRectF(rt.left()+3, rt.top()+3, 54, 54);
//        int startAngle = 90 * 16;
//        int spanAngle = -(m_isDrawProgressBar * 96);//16*6
//        QPen pen1;
//        pen1.setColor(QColor(37, 193, 148));
//        pen1.setWidth(3);
//        painter.setPen(pen1);
//        QPainter painter2(this);
//        QPen pen2;
//        pen2.setColor(QColor(205, 205, 205));
//        pen2.setWidth(2);  
//        painter2.setBrush(QBrush(qRgb(205, 205, 205)));
//        painter2.setPen(pen2);
//        painter2.drawEllipse(QPointF(30,30),28,28);
//        painter.drawArc(circle,startAngle,spanAngle);
//    }
//    else if(m_isCancelDragHover == RECORD_BUTTON)
//    {
//        QPushButton::paintEvent(e);
//        QPainter painter(this);
//        QPen pen1;
//        pen1.setColor(QColor(0, 0, 0, 25.5));
//        pen1.setWidth(2);
//        painter.setPen(pen1);
//        painter.drawEllipse(QPointF(30,30),28,28);
//    }
//    else if(m_isCancelDragHover == CANCEL_BUTTON)
//    {
//        QPushButton::paintEvent(e);
//        QPainter painter(this);
//        painter.setBrush(QBrush(qRgb(255, 255, 255)));
//        painter.drawEllipse(QPointF(28,28),22,22);
//        painter.setPen(qRgb(255, 255, 255));
//        painter.drawEllipse(QPointF(28,28),22,22);
//        painter.drawPixmap(QPointF(14,13),QPixmap(m_strIconPath + "cancel_rec_voicemsg_normal.png"));
//    }
//    else if(m_isCancelDragHover == CANCEL_HOVER)
//    {
//        QPushButton::paintEvent(e);
//        QPainter painter(this);
//        painter.setBrush(QBrush(qRgb(249, 45, 45)));
//        painter.drawEllipse(QPointF(28,28),27,27);
//        painter.setPen(qRgb(249, 45, 45));
//        painter.drawEllipse(QPointF(28,28),27,27);
//        painter.drawPixmap(QPointF(13,13),QPixmap(m_strIconPath + "cancel_rec_voicemsg_hover.png"));
//    }
//	 if(m_weatherCustomPaint && 0 < m_unreadMsgNum)
//    {
//        QPushButton::paintEvent(e);
//        QPainter painter(this);
//        QRect rt = this->rect();
//        QFont font;
//        font.setPointSize(10);
//        if( 10 > m_unreadMsgNum)
//        {
//            QRect msgm_unreadMsgNum = QRect(rt.right() - 20, rt.top() + 16, 16, 16);
//            painter.setPen(qRgb(255, 60, 60));
//            painter.setBrush(QBrush(qRgb(255, 60, 60)));
//            painter.drawEllipse(msgm_unreadMsgNum);
//            painter.setPen(Qt::white);
//            painter.setFont(font);
//            painter.drawText(msgm_unreadMsgNum, Qt::AlignCenter, QString::number(m_unreadMsgNum, 10));
//        }
//        else if(99 < m_unreadMsgNum)
//        {
//            QRect halfCircleL = QRect(rt.right() - 32, rt.top() + 16, 16, 16);
//            QRect halfCircleR = QRect(rt.right() - 18, rt.top() + 16, 16, 16);
//            QRect midRect = QRect(rt.right() - 24, rt.top() + 16, 14, 16);
//            QRect msgm_unreadMsgNum = QRect(rt.right() - 30, rt.top() + 16, 28, 16);
//            painter.setPen(qRgb(255, 60, 60));
//            painter.setBrush(QBrush(qRgb(255, 60, 60)));
//            painter.drawEllipse(halfCircleL);
//            painter.drawEllipse(halfCircleR);
//            painter.drawRect(midRect);
//            painter.setPen(Qt::white);
//            painter.setFont(font);
//            painter.drawText(msgm_unreadMsgNum, Qt::AlignCenter, "99+");
//        }
//        else
//        {
//            QRect halfCircleL = QRect(rt.right() - 24, rt.top() + 16, 16, 16);
//            QRect halfCircleR = QRect(rt.right() - 16, rt.top() + 16, 16, 16);
//            QRect midRect = QRect(rt.right() - 16, rt.top() + 16, 8, 16);
//            QRect msgm_unreadMsgNum = QRect(rt.right() - 23, rt.top() + 16, 24, 16);
//            painter.setPen(qRgb(255, 60, 60));
//            painter.setBrush(QBrush(qRgb(255, 60, 60)));
//            painter.drawEllipse(halfCircleL);
//            painter.drawEllipse(halfCircleR);
//            painter.drawRect(midRect);
//            painter.setPen(Qt::white);
//            painter.setFont(font);
//            painter.drawText(msgm_unreadMsgNum, Qt::AlignCenter, QString::number(m_unreadMsgNum, 10));
//        }
//    }
//    else if(m_showGreenPoint != HIDE)
//    {
//        QString LANG = UIUtility::getLoginLanguage();
//        switch(m_showGreenPoint)
//        {
//            case CURLINE :
//                {
//                    if(LANG == "en_us")
//                    {
//                        QPushButton::paintEvent(e);
//                        QPainter painter(this);
//                        QRect rt = this->rect();
//                        QRectF greenpoint = QRectF(rt.right() - 44, rt.top() + 12, 7, 7);
//                        painter.setPen(qRgb(0, 255, 108));
//                        painter.setBrush(QBrush(qRgb(0, 255, 108)));
//                        painter.drawEllipse(greenpoint);
//                    }
//                    else
//                    {
//                        QPushButton::paintEvent(e);
//                        QPainter painter(this);
//                        QRect rt = this->rect();
//                        QRectF greenpoint = QRectF(rt.right() - 66, rt.top() + 12, 7, 7);
//                        painter.setPen(qRgb(0, 255, 108));
//                        painter.setBrush(QBrush(qRgb(0, 255, 108)));
//                        painter.drawEllipse(greenpoint);
//                    }
//                }
//                break;
//            case MEETING :
//                {
//                    if(LANG == "en_us")
//                    {
//                        QPushButton::paintEvent(e);
//                        QPainter painter(this);
//                        QRect rt = this->rect();
//                        QRectF greenpoint = QRectF(rt.right() - 12, rt.top() + 12, 7, 7);
//                        painter.setPen(qRgb(0, 255, 108));
//                        painter.setBrush(QBrush(qRgb(0, 255, 108)));
//                        painter.drawEllipse(greenpoint);
//                    }
//                    else
//                    {
//                        QPushButton::paintEvent(e);
//                        QPainter painter(this);
//                        QRect rt = this->rect();
//                        QRectF greenpoint = QRectF(rt.right() - 66, rt.top() + 12, 7, 7);
//                        painter.setPen(qRgb(0, 255, 108));
//                        painter.setBrush(QBrush(qRgb(0, 255, 108)));
//                        painter.drawEllipse(greenpoint);
//                    }
//                }
//                break;
//        }
//
//    }
//    else
//    {
//       QPushButton::paintEvent(e);
//    }
//
//  //  QPushButton::paintEvent(e);
//}
//
//void CCustomPushButton::setDrawProgressBar(int bar)
//{
//    m_isDrawProgressBar = bar;
//}
//
//void CCustomPushButton::setDragHoverFlag(CANCELSTATUS flag)
//{
//    m_isCancelDragHover = flag;
//}
//
//void CCustomPushButton::startDrag()
//{
//    QDrag *drag = new QDrag(UIContext_T::instance()->getDialogLayoutWindow());
//    if(drag != NULL)
//    {
//        QMimeData *mimeData = new QMimeData;
//        mimeData->setText("RecordVoiceMsg");
//        drag->setMimeData(mimeData);
//        //设置拖动图标为半透明
//        QPixmap pixDis(m_strIconPath + "record_voicemsg.png");
//        QPixmap output(this->size());
//        output.fill(Qt::transparent);
//        QPainter p(&output);
//        p.setOpacity(0.5);
//        QRectF target(0, 0, this->size().width(), this->size().height());
//        QRectF source(1, 1, this->size().width(), this->size().height());
//        p.drawPixmap(target,pixDis,source);
//        p.end();
//        drag->setPixmap(output);
//        Qt::DropAction dropAc = drag->exec(Qt::MoveAction);
//        if(dropAc == Qt::IgnoreAction)
//        {
//            GUIEvtNotifier_T::instance()->notifSendVoiceMsg();
//        }
//        delete drag;
//        drag = NULL;
//    }
//}
//
//void CCustomPushButton::setPaintEventMode(bool weatherCustomPaintMode)
//{
//    m_weatherCustomPaint = weatherCustomPaintMode;
//}
//
//void CCustomPushButton::setRTMessageNum(int num)
//{
//    m_unreadMsgNum = num;
//}
//int CCustomPushButton::getRTMessageNum()
//{
//    return m_unreadMsgNum;
//}
//
//void CCustomPushButton::isShowGreenPoint(int isshow)
//{
//    m_showGreenPoint = isshow;
//}

