#ifndef VSNAPSHOT_H
#define VSNAPSHOT_H

#include <QOpenGLShaderProgram>
#include <QOpenGLFunctions>
#include <QOpenGLTexture>
#include <QOpenGLWidget>
#include <QFile>
#include <QFrame>
#include <QtGui>
#include "mediasdk/include/mediamanager.h"

class QPushButton;
class QLabel;
class VPlayWindow;
class SnapShotWindow :public QWidget
{
	Q_OBJECT
public:
	SnapShotWindow(long long resID, YuvFrame* frame, QWidget* parent);
	~SnapShotWindow();
	void playOneYuvFrame(YuvFrame* frame);
	void deleteSnapShotMemory();
	void setCid(int cid) { m_Cid = cid; };
protected:
	void closeEvent(QCloseEvent* event);
private:
	void initVarUI();
	void prepareUI();
	void prepareSlots();

signals:
	void signal_EnsureSnapshot();
	void signal_CancelSnapshot();

public slots:
	void slot_EnsureSnapshot();
	void slot_CancelSnapshot();

private:
	long long m_Cid;
	YuvFrame* m_YuvFrame;
	QPushButton* m_EnsureBtn;
	QPushButton* m_CancelBtn;
	VPlayWindow* m_pVPlayWindow;
};

#endif // VSNAPSHOT_H
