#ifndef VIDEOINFO_H
#define VIDEOINFO_H

#include <QtGui>
#include <QFrame>
#include <QVBoxLayout>
#include <QLabel>

class VideoInformation : public QFrame
{
    Q_OBJECT

public:
    explicit VideoInformation(QWidget *parent = 0);
    void setVideoSizeInfo(QString);
    void setVideoBitRateInfo(QString);
    void setVideoPacketLossRateInfo(QString);

protected:
    void focusOutEvent(QFocusEvent *);

private:
    QVBoxLayout *mainLayout;
    QHBoxLayout *sizeLayout;
    QHBoxLayout *rateLayout;
    QHBoxLayout *lossLayout;

    QLabel *m_lbVideoSize;
    QLabel *m_lbVideoSizeInfo;
    QLabel *m_lbVideoRate;
    QLabel *m_lbVideoRateInfo;
    QLabel *m_lbVideoLoss;
    QLabel *m_lbVideoLossInfo;

    // long long m_iResID;
};

#endif // VIDEOINFO_H
