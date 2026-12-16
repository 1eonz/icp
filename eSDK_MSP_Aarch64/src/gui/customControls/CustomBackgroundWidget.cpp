/********************************************************************
Copyright 2012,TD-Tech. Co., Ltd.
Filename:    CustomBackgroundWidget.cpp
Author:      yuhaipeng
Created:     2014/09/02 9:22
Description: 九宫格、横向三格等背景图
*********************************************************************/

#include "CustomBackgroundWidget.h"
#include <QLabel>
#include <QPainter>
#include <QApplication>
#include "common/log/logsrv.h"
CCustomBackgroundWidget::CCustomBackgroundWidget(BackgroundType type,QWidget *parent) :
    QWidget(parent)
  , m_type(type)
  , m_bTypePaint(true)
{
    this->setAttribute(Qt::WA_TranslucentBackground, true);
	m_OriWindowFlags = this->windowFlags();
        switch(m_type){
        case mainWindow:
            break;
        case aboveToolBackground:
            break;
        case panelBackground:
            break;
        case headBackground:
        case toolBackground:
        case nToolBackground:
            this->setFixedHeight(38);
            break;
        case videotoolBackground:
            this->setFixedHeight(27);
            break;
        case videotitleBackground:
            this->setFixedHeight(22);
            break;
        case separetorBackground:
            this->setFixedHeight(2);
            break;
        case dlgBackground:
            break;
        case halfopacityBackground:
            break;
        case tableTopManageBackground:
            this->setFixedHeight(39);
            break;
        case videoselectBackgruond:
            break;
        default:
            break;
        }
}

bool CCustomBackgroundWidget::event(QEvent* event)
{
	if (QEvent::Leave == event->type()) {
        MSP_LOG_INFO << "CCustomBackgroundWidget QEvent::Leave";
		emit setHideFlagSignal();
	}
	return QWidget::event(event);
}

void CCustomBackgroundWidget::paintEvent(QPaintEvent *event)
{

    QPainter painter(this);
    //画背景图
    if(m_bTypePaint)
    {
        drawBackgroundPixmap(painter);

        painter.setPen(Qt::NoPen);
        switch(m_type){
        case mainWindow:
        {
            //if(UIContext_T::instance()->isAdvancedSuite()){
            //    if(UIContext_T::instance()->getSkinStyle() == skinGirl){
            //        painter.setBrush(QBrush(QColor("#edf3f9")));
            //        painter.drawRect(0,0,this->width(),this->height());
            //    }else{
            //        painter.setBrush(QBrush(QColor("#2d2e2f")));
            //        painter.drawRect(0,0,this->width(),this->height());
            //    }
            //}else{
            //    painter.setBrush(QBrush(QColor("#595959")));
            //    painter.drawRect(40,40,this->width()-80,this->height()-80);
            //}
            break;
        }
        case aboveToolBackground:
        {
            //if(UIContext_T::instance()->isAdvancedSuite()){
            //    if(UIContext_T::instance()->getSkinStyle() == skinGirl){
            //        painter.setBrush(QBrush(QColor("#edf3f9")));
            //        painter.drawRect(0,0,this->width(),this->height());
            //    }else{
            //        painter.setBrush(QBrush(QColor("#2d2e2f")));
            //        painter.drawRect(0,0,this->width(),this->height());
            //    }

            //}else{
            //    painter.setBrush(QBrush(QColor("#282828")));
            //    painter.drawRect(8,8,this->width()-16,this->height()-16);
            //}
            break;
        }
        case panelBackground:
        {
            //painter.setBrush(QBrush(QColor("#282828")));
            //painter.drawRect(8,8,this->width()-16,this->height()-16);
            break;
        }
        case npanelBackground:
        {
            //if(UIContext_T::instance()->isAdvancedSuite()){
            //    if(UIContext_T::instance()->getSkinStyle() == skinGirl){
            //        painter.setBrush(QBrush(QColor("#dae3eb")));
            //        painter.drawRect(8,8,this->width()-16,this->height()-16);
            //    }else{
            //        painter.setBrush(QBrush(QColor("#18191a")));
            //        painter.drawRect(8,8,this->width()-16,this->height()-16);
            //    }
            //}else{
            //    painter.setBrush(QBrush(QColor("#282828")));
            //    painter.drawRect(8,8,this->width()-16,this->height()-16);
            //}
            break;
        }
        case dlgBackground:
        {
            //if(UIContext_T::instance()->isAdvancedSuite()){
            //    painter.setRenderHint(QPainter::Antialiasing, true);
            //    painter.setBrush(QBrush(QColor(0,0,0,100)));
            //    painter.drawRect(10,10,this->width()-18,this->height()-18);
            //    if(UIContext_T::instance()->getSkinStyle() == skinGirl){
            //        painter.setBrush(QBrush(QColor("#edf3f9")));
            //        painter.drawRoundRect(0,0,this->width()-8,this->height()-8,2,2);
            //    }else{
            //        painter.setBrush(QBrush(QColor("#2d2e2f")));
            //        painter.drawRoundRect(0,0,this->width()-8,this->height()-8,2,2);
            //    }
            //}else{
            //    painter.setBrush(QBrush(QColor("#757575")));
            //    painter.drawRect(12,28,this->width()-12-12,this->height()-14-28);
            //}
            break;
        }
        case headBackground:{
            //if(UIContext_T::instance()->isAdvancedSuite()){
            //    if(UIContext_T::instance()->getSkinStyle() == skinGirl){
            //        painter.setBrush(QBrush(QColor("#edf3f9")));
            //        painter.drawRect(0,0,this->width(),this->height());
            //        painter.setBrush(QBrush(QColor("#3f6a95")));
            //        painter.drawRect(0,0,this->width(),2);
            //    }else
            //    {
            //        painter.setBrush(QBrush(QColor("#2d2e2f")));
            //        painter.drawRect(0,0,this->width(),this->height());
            //        painter.setBrush(QBrush(QColor("#0090ff")));
            //        painter.drawRect(0,0,this->width(),2);
            //    }

            //}else{

            //}
            break;
        }
        case nToolBackground:{
            //if(UIContext_T::instance()->isAdvancedSuite()){
            //    if(UIContext_T::instance()->getSkinStyle() == skinGirl){
            //        painter.setBrush(QBrush(QColor("#ffffff")));
            //        painter.drawRect(0,0,this->width(),this->height());
            //    }else{
            //        painter.setBrush(QBrush(QColor("#2d2e2f")));
            //        painter.drawRect(0,0,this->width(),this->height());
            //    }
            //}
            break;
        }
        case toolBackground: break;
        case videotoolBackground:break;
        case separetorBackground:break;
        case halfopacityBackground:break;
        case tableTopManageBackground:break;
        default:
            break;
        }
    }

    QWidget::paintEvent(event);
}

void CCustomBackgroundWidget::drawBackgroundPixmap(QPainter& painter)
{
    const QString iconPath = QApplication::applicationDirPath() + "/res/icon/";
    int size;

    switch(m_type)
    {
        case mainWindow:
        {
            //if(UIContext_T::instance()->isAdvancedSuite()){
            //}else
            {
                size = 40;
                painter.drawPixmap(0,0,size,size,QPixmap(iconPath+ "bg_top_left.png"));
                painter.drawPixmap(size,0,this->width()-2*size,size,QPixmap(iconPath+ "bg_top_middle.png"));
                painter.drawPixmap(this->width()-size,0,size,size,QPixmap(iconPath+ "bg_top_right.png"));
                painter.drawPixmap(0,size,size,this->height()-2*size,QPixmap(iconPath+ "bg_centre_left.png"));
                painter.drawPixmap(0,this->height()-size,size,size,QPixmap(iconPath+ "bg_down_left.png"));
                painter.drawPixmap(size,this->height()-size,this->width()-2*size,size,QPixmap(iconPath+ "bg_down_middle.png"));
                painter.drawPixmap(this->width()-size,this->height()-size,size,size,QPixmap(iconPath+ "bg_down_right.png"));
                painter.drawPixmap(this->width()-size,size,size,this->height()-2*size,QPixmap(iconPath+ "bg_centre_right.png"));
            }
            break;
        }
        case aboveToolBackground:
        {
            //if(UIContext_T::instance()->isAdvancedSuite()){
            //}else
            {
                size = 8;
                painter.drawPixmap(0,0,size,size,QPixmap(iconPath+ "mb_top_left.png"));
                painter.drawPixmap(size,0,this->width()-2*size,size,QPixmap(iconPath+ "mb_top_middle.png"));
                painter.drawPixmap(this->width()-size,0,size,size,QPixmap(iconPath+ "mb_top_right.png"));
                painter.drawPixmap(0,size,size,this->height()-2*size,QPixmap(iconPath+ "mb_centre_left.png"));
                painter.drawPixmap(0,this->height()-size,size,size,QPixmap(iconPath+ "mb_down_left.png"));
                painter.drawPixmap(size,this->height()-size,this->width()-2*size,size,QPixmap(iconPath+ "mb_down_middle.png"));
                painter.drawPixmap(this->width()-size,this->height()-size,size,size,QPixmap(iconPath+ "mb_down_right.png"));
                painter.drawPixmap(this->width()-size,size,size,this->height()-2*size,QPixmap(iconPath+ "mb_centre_right.png"));
            }
            break;
        }
        case panelBackground:
        {
            size = 8;
            painter.drawPixmap(0,0,size,size,QPixmap(iconPath+ "mb_top_left.png"));
            painter.drawPixmap(size,0,this->width()-2*size,size,QPixmap(iconPath+ "mb_top_middle.png"));
            painter.drawPixmap(this->width()-size,0,size,size,QPixmap(iconPath+ "mb_top_right.png"));
            painter.drawPixmap(0,size,size,this->height()-2*size,QPixmap(iconPath+ "mb_centre_left.png"));
            painter.drawPixmap(0,this->height()-size,size,size,QPixmap(iconPath+ "mb_down_left.png"));
            painter.drawPixmap(size,this->height()-size,this->width()-2*size,size,QPixmap(iconPath+ "mb_down_middle.png"));
            painter.drawPixmap(this->width()-size,this->height()-size,size,size,QPixmap(iconPath+ "mb_down_right.png"));
            painter.drawPixmap(this->width()-size,size,size,this->height()-2*size,QPixmap(iconPath+ "mb_centre_right.png"));
            break;
        }
        case npanelBackground:
        {
            //if(!UIContext_T::instance()->isAdvancedSuite()){
            //    size = 8;
            //    painter.drawPixmap(0,0,size,size,QPixmap(iconPath+ "mb_top_left.png"));
            //    painter.drawPixmap(size,0,this->width()-2*size,size,QPixmap(iconPath+ "mb_top_middle.png"));
            //    painter.drawPixmap(this->width()-size,0,size,size,QPixmap(iconPath+ "mb_top_right.png"));
            //    painter.drawPixmap(0,size,size,this->height()-2*size,QPixmap(iconPath+ "mb_centre_left.png"));
            //    painter.drawPixmap(0,this->height()-size,size,size,QPixmap(iconPath+ "mb_down_left.png"));
            //    painter.drawPixmap(size,this->height()-size,this->width()-2*size,size,QPixmap(iconPath+ "mb_down_middle.png"));
            //    painter.drawPixmap(this->width()-size,this->height()-size,size,size,QPixmap(iconPath+ "mb_down_right.png"));
            //    painter.drawPixmap(this->width()-size,size,size,this->height()-2*size,QPixmap(iconPath+ "mb_centre_right.png"));
            //}
            //break;
        }
        case headBackground:
        {
            //if(UIContext_T::instance()->isAdvancedSuite()){
            //    break;
            //}else
             {
                //高度固定所以用定值
                size = 8;
                painter.drawPixmap(0,0,size,38,QPixmap(iconPath+ "tab_left.png"));
                painter.drawPixmap(size,0,this->width()-2*size,38,QPixmap(iconPath+ "tab_middle.png"));
                painter.drawPixmap(this->width()-size,0,size,38,QPixmap(iconPath+ "tab_right.png"));
                break;
            }
        }
        case toolBackground:
        {
            //高度固定所以用定值
            size = 8;
            painter.drawPixmap(0,0,size,38,QPixmap(iconPath+ "tab_left.png"));
            painter.drawPixmap(size,0,this->width()-2*size,38,QPixmap(iconPath+ "tab_middle.png"));
            painter.drawPixmap(this->width()-size,0,size,38,QPixmap(iconPath+ "tab_right.png"));
            break;
        }
        case nToolBackground:
        {
            //if(!UIContext_T::instance()->isAdvancedSuite()){
            //    //高度固定所以用定值
            //    size = 8;
            //    painter.drawPixmap(0,0,size,38,QPixmap(iconPath+ "tab_left.png"));
            //    painter.drawPixmap(size,0,this->width()-2*size,38,QPixmap(iconPath+ "tab_middle.png"));
            //    painter.drawPixmap(this->width()-size,0,size,38,QPixmap(iconPath+ "tab_right.png"));
            //}
            break;
        }
        case videotoolBackground:
        {
            //高度固定所以用定值
            painter.drawPixmap(0,0,this->width(),this->height(),QPixmap(iconPath+ "tool_bar.png"));
            break;
        }
        case separetorBackground:
        {
            //高度固定所以用定值
            size = 3;
            painter.drawPixmap(0,0,size,2,QPixmap(iconPath+ "separateLine_left.png"));
            painter.drawPixmap(size,0,this->width()-2*size-1,2,QPixmap(iconPath+ "separateLine_middle.png"));
            painter.drawPixmap(this->width()-size-1,0,size+1,2,QPixmap(iconPath+ "separateLine_right.png"));
            break;
        }
        case dlgBackground:
        {
            //if(UIContext_T::instance()->isAdvancedSuite()){
            //    painter.drawPixmap(this->width()-8,2, 8,this->height()-10,QPixmap(iconPath+ "highEnd/shadow_right.png"));
            //    painter.drawPixmap(2,this->height()-8,this->width()-10,8,QPixmap(iconPath+ "highEnd/shadow_bottom.png"));
            //    painter.drawPixmap(this->width()-8,this->height()-8,8,8,QPixmap(iconPath+ "highEnd/shadow_bottomRight.png"));
            //}else
            {
                size = 40;
                painter.drawPixmap(0,0,12,28,QPixmap(iconPath+ "Dlg_topleft.png"));
                painter.drawPixmap(12,0,this->width()-2*12,28,QPixmap(iconPath+ "Dlg_topmiddle.png"));
                painter.drawPixmap(this->width()-12,0,12,28,QPixmap(iconPath+ "Dlg_topright.png"));
                painter.drawPixmap(0,28,12,this->height()-28-14,QPixmap(iconPath+ "Dlg_middleleft.png"));
                painter.drawPixmap(0,this->height()-14,12,14,QPixmap(iconPath+ "Dlg_bottomleft.png"));
                painter.drawPixmap(12,this->height()-14,this->width()-12-12,14,QPixmap(iconPath+ "Dlg_bottommiddle.png"));
                painter.drawPixmap(this->width()-12,this->height()-14,12,14,QPixmap(iconPath+ "Dlg_bottomright.png"));
                painter.drawPixmap(this->width()-12,28,12,this->height()-28-14,QPixmap(iconPath+ "Dlg_middleright.png"));
            }
            break;
        }
        case videotitleBackground:
        {
            painter.drawPixmap(64,0,this->width(),this->height(),QPixmap(iconPath+ "status_bar.png"));
            break;
        }
        case halfopacityBackground:
        {
            size = 2;
            painter.drawPixmap(0,0,size,size,QPixmap(iconPath+ "video_menu_top_left.png"));
            painter.drawPixmap(size,0,this->width()-2*size,size,QPixmap(iconPath+ "video_menu_top_middle.png"));
            painter.drawPixmap(this->width()-size,0,size,size,QPixmap(iconPath+ "video_menu_top_right.png"));
            painter.drawPixmap(0,size,size,this->height()-2*size,QPixmap(iconPath+ "video_menu_centre_left.png"));
            painter.drawPixmap(0,this->height()-size,size,size,QPixmap(iconPath+ "video_menu_down_left.png"));
            painter.drawPixmap(size,this->height()-size,this->width()-2*size,size,QPixmap(iconPath+ "video_menu_down_middle.png"));
            painter.drawPixmap(this->width()-size,this->height()-size,size,size,QPixmap(iconPath+ "video_menu_down_right.png"));
            painter.drawPixmap(this->width()-size,size,size,this->height()-2*size,QPixmap(iconPath+ "video_menu_centre_right.png"));
            painter.drawPixmap(size,size,this->width()-2*size,this->height()-2*size,QPixmap(iconPath+ "video_menu_centre_middle.png"));
            break;
        }
        case tableTopManageBackground:
        {
            //高度固定所以用定值
            size = 6;
            painter.drawPixmap(8,0,size,39,QPixmap(iconPath+ "bg_calling_left.png"));
            painter.drawPixmap(size+8,0,this->width()-2*size-16,39,QPixmap(iconPath+ "bg_calling_middle.png"));
            painter.drawPixmap(this->width()-size-8,0,size,39,QPixmap(iconPath+ "bg_calling_right.png"));
            break;
        }
        case videoselectBackgruond:
        {
            size = 8;
            //painter.drawPixmap(0,0,size,size,QPixmap(iconPath+ "video_selected_top_left.png"));
            //painter.drawPixmap(size,0,this->width()-2*size,size,QPixmap(iconPath+ "video_selected_top_middle.png"));
            //painter.drawPixmap(this->width()-size,0,size,size,QPixmap(iconPath+ "video_selected_top_right.png"));
            //painter.drawPixmap(0,size,size,this->height()-2*size,QPixmap(iconPath+ "video_selected_centre_left.png"));
            //painter.drawPixmap(0,this->height()-size,size,size,QPixmap(iconPath+ "video_selected_down_left.png"));
            //painter.drawPixmap(size,this->height()-size,this->width()-2*size,size,QPixmap(iconPath+ "video_selected_down_middle.png"));
            //painter.drawPixmap(this->width()-size,this->height()-size,size,size,QPixmap(iconPath+ "video_selected_down_right.png"));
            //painter.drawPixmap(this->width()-size,size,size,this->height()-2*size,QPixmap(iconPath+ "video_selected_centre_right.png"));
            break;
        }
    }
}
