#include "videoinfo.h"
#include "customControls/CustomBackgroundWidget.h"
#include <QVBoxLayout>
#include <QLabel>

#define INFO_W                  200
#define INFO_H                  100
#define INFO_LB_HEAD_W          110
#define INFO_LB_HEAD_H          20
#define INFO_LB_DATA_W          60
#define INFO_LB_DATA_H          20

VideoInformation::VideoInformation(QWidget *parent) :
    QFrame(parent)
{
    setFixedSize(INFO_W, INFO_H);
    CCustomBackgroundWidget* m_pPtzSetting = new CCustomBackgroundWidget(halfopacityBackground,this);
    m_pPtzSetting->setFixedSize(INFO_W, INFO_H);
//    m_pPtzSetting->setFixedSize(184,94);
    //布局管理器
    mainLayout = new QVBoxLayout();
    sizeLayout = new QHBoxLayout();
    rateLayout = new QHBoxLayout();
    lossLayout = new QHBoxLayout();

    //分辨率标签
    QString title = QString::fromUtf8("\xe5\x88\x86\xe8\xbe\xa8\xe7\x8e\x87\x3a");
    m_lbVideoSize = new QLabel(title, this);
    m_lbVideoSize->setFixedSize(INFO_LB_HEAD_W, INFO_LB_HEAD_H);
    m_lbVideoSize->setAlignment(Qt::AlignRight | Qt::AlignCenter);
    m_lbVideoSizeInfo = new QLabel(tr(""), this);
    m_lbVideoSizeInfo->setFixedSize(INFO_LB_DATA_W, INFO_LB_DATA_H);
    //码率标签
    title = QString::fromUtf8("\xe7\xa0\x81\xe7\x8e\x87\x3a");
    m_lbVideoRate = new QLabel(title, this);
    m_lbVideoRate->setFixedSize(INFO_LB_HEAD_W, INFO_LB_HEAD_H);
    m_lbVideoRate->setAlignment(Qt::AlignRight | Qt::AlignCenter);
    m_lbVideoRateInfo = new QLabel(tr(""), this);
    m_lbVideoRateInfo->setFixedSize(INFO_LB_DATA_W, INFO_LB_DATA_H);
	//编码格式
	title = QString::fromUtf8("\xe7\xbc\x96\xe7\xa0\x81\xe6\xa0\xbc\xe5\xbc\x8f\x3a");
    m_lbVideoLoss = new QLabel(title, this);
    m_lbVideoLoss->setFixedSize(INFO_LB_HEAD_W, INFO_LB_HEAD_H);
    m_lbVideoLoss->setAlignment(Qt::AlignRight | Qt::AlignCenter);
    m_lbVideoLossInfo = new QLabel(tr(""), this);
    m_lbVideoLossInfo->setFixedSize(INFO_LB_DATA_W, INFO_LB_DATA_H);

    sizeLayout->addWidget(m_lbVideoSize);
    sizeLayout->addWidget(m_lbVideoSizeInfo);
    rateLayout->addWidget(m_lbVideoRate);
    rateLayout->addWidget(m_lbVideoRateInfo);
    lossLayout->addWidget(m_lbVideoLoss);
    lossLayout->addWidget(m_lbVideoLossInfo);

    mainLayout->addLayout(sizeLayout);
    mainLayout->addLayout(rateLayout);
    mainLayout->addLayout(lossLayout);

    m_pPtzSetting->setLayout(mainLayout);

    setStyleSheet("\
            QFrame{color: white; background: transparent;border:none} \
            QLabel{color: white; border:none;font-size:11px;} \
                  ");
    setWindowFlags(Qt::FramelessWindowHint);

    setFocusPolicy(Qt::NoFocus);
}

void VideoInformation::setVideoSizeInfo(QString size)
{
    m_lbVideoSizeInfo->setText(size);
}

void VideoInformation::setVideoBitRateInfo(QString bit)
{
    m_lbVideoRateInfo->setText(bit);
}

void VideoInformation::setVideoPacketLossRateInfo(QString packet)
{
    m_lbVideoLossInfo->setText(packet);
}

void VideoInformation::focusOutEvent(QFocusEvent *)
{
    if (!underMouse())
    {
        this->close();
    }
}
