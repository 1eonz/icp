/********************************************************************
Copyright 2012,TD-Tech. Co., Ltd.
Filename:    vplaylet.cpp
Author:      Wu yu wei
Created:     2012/12/16 18:30
Description: 视频播放显示小窗格
*********************************************************************/
#include <QOpenGLWidget>
#include <QOpenGLTexture>
#include <QOpenGLBuffer>
#include <QApplication>
#include <QVBoxLayout>
#include <QMouseEvent>
#include <QPushButton>
#include <QPainter>

#include "vsnapshot.h"
#include "vplaywindow.h"

SnapShotWindow::SnapShotWindow(long long resID, YuvFrame* frame, QWidget* parent) :QWidget(parent)
, m_YuvFrame(frame)
, m_Cid(resID)
{
	QString title = QString::fromUtf8("\xe9\xa2\x84\xe8\xa7\x88");
	this->setWindowTitle(title);
	this->setWindowFlags(Qt::Window | Qt::WindowSystemMenuHint | Qt::WindowMinimizeButtonHint | Qt::WindowCloseButtonHint);
	initVarUI();
	prepareUI();
	prepareSlots();
}

SnapShotWindow::~SnapShotWindow()
{
}

void SnapShotWindow::initVarUI()
{
	//成员变量 初始化
}

void SnapShotWindow::prepareUI()
{
	this->resize(800, 500);
	this->move(10, 100);
	m_CancelBtn = new QPushButton(this);
	QString title = QString::fromUtf8("\xe5\x8f\x96\xe6\xb6\x88");
	m_CancelBtn->setText(title);
	m_CancelBtn->resize(60, 30);
	m_CancelBtn->move(300, 10);
	m_CancelBtn->setVisible(true);

	m_EnsureBtn = new QPushButton(this);
	title = QString::fromUtf8("\xe4\xbf\x9d\xe5\xad\x98");
	m_EnsureBtn->setText(title);
	m_EnsureBtn->resize(60, 30);
	m_EnsureBtn->move(400, 10);
	m_EnsureBtn->setVisible(true);

	m_pVPlayWindow = new VPlayWindow(m_Cid, nullptr, this);
	m_pVPlayWindow->move(0, 50);
	m_pVPlayWindow->resize(800, 450);
	m_pVPlayWindow->setVisible(true);
	this->setVisible(false);
}

void SnapShotWindow::prepareSlots()
{
	connect(m_EnsureBtn, SIGNAL(clicked()), this, SLOT(slot_EnsureSnapshot()));
	connect(m_CancelBtn, SIGNAL(clicked()), this, SLOT(slot_CancelSnapshot()));
}

void SnapShotWindow::slot_EnsureSnapshot()
{
	this->setVisible(false);
	emit signal_EnsureSnapshot();
}

void SnapShotWindow::slot_CancelSnapshot()
{
	this->setVisible(false);
	emit signal_CancelSnapshot();
}

void SnapShotWindow::playOneYuvFrame(YuvFrame* frame)
{
	m_YuvFrame = frame;
	m_pVPlayWindow->setYuvFrame(frame);
	this->setVisible(true);
	m_pVPlayWindow->playFrame();
}

void SnapShotWindow::deleteSnapShotMemory()
{
	if (NULL != m_YuvFrame->planes[0]) {
		delete m_YuvFrame->planes[0];
	}
	m_pVPlayWindow->setYuvFrame(NULL);
}

void SnapShotWindow::closeEvent(QCloseEvent* event)
{
	this->setVisible(false);
	emit signal_CancelSnapshot();
	event->ignore();
}