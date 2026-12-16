#ifndef VPLAYWINDOW_H
#define VPLAYWINDOW_H

#include <QOpenGLShaderProgram>
#include <QOpenGLFunctions>
#include <QOpenGLTexture>
#include <QOpenGLWidget>
#include <QFile>
#include <QFrame>
#include <QtGui>
#include <QMutex>
#include <QPixmap>
#include "VPlayWindow.h"
#include "mediasdk/include/mediamanager.h"

class QPushButton;
class QLabel;
class VPlaylet;
class VideoInformation;
class VToolPanel;
class CCustomBackgroundWidget;

#define ATTRIB_VERTEX 3
#define ATTRIB_TEXTURE 4
class VPlayWindow :public QOpenGLWidget, protected QOpenGLFunctions
{
	Q_OBJECT
public:
	VPlayWindow(long long resID, YuvFrame* frame, QWidget* parent);
	~VPlayWindow();
	void playFrame();
	void setYuvFrame(YuvFrame *frame);
	void setCid(int cid) { m_Cid = cid; };
protected:
	void initializeGL() Q_DECL_OVERRIDE;
	void resizeGL(int w, int h) Q_DECL_OVERRIDE;
	void paintGL() Q_DECL_OVERRIDE;
private:
	GLuint textureUniformY; //y纹理数据位置
	GLuint textureUniformU; //u纹理数据位置
	GLuint textureUniformV; //v纹理数据位置
	GLuint id_y; //y纹理对象ID
	GLuint id_u; //u纹理对象ID
	GLuint id_v; //v纹理对象ID
	QOpenGLTexture* m_pTextureY;  //y纹理对象
	QOpenGLTexture* m_pTextureU;  //u纹理对象
	QOpenGLTexture* m_pTextureV;  //v纹理对象
	QOpenGLShader* m_pVSHader;  //顶点着色器程序对象
	QOpenGLShader* m_pFSHader;  //片段着色器对象
	QOpenGLShaderProgram* m_pShaderProgram; //着色器程序容器
	int m_nVideoW; //视频分辨率宽
	int m_nVideoH; //视频分辨率高
	unsigned char* m_pBufYuv420p;
	long long m_Cid;
	YuvFrame* m_YuvFrame;
};

class yuvFrameBuf;
class VRegionZoomInWindow :public QWidget
{
	Q_OBJECT
public:
	VRegionZoomInWindow(long long resID, QWidget* parent);
	~VRegionZoomInWindow();
	void setYuvFrameBuf(yuvFrameBuf* value);
	bool isNullYuvFrameBuf();
	void setCid(int cid) { m_iResID = cid; };

private:
	//计算绘图起始位置
	QRect calcTargetPaintRect(QSize imgsize, bool bRotateFlag = false);
	QSize scale(QSize src, QSize dst, Qt::AspectRatioMode iRatioMode = Qt::KeepAspectRatio);

protected:
	void paintEvent(QPaintEvent* event);
	void mousePressEvent(QMouseEvent* event);
	void mouseReleaseEvent(QMouseEvent* event);
	void mouseMoveEvent(QMouseEvent* event);
	void pixmapDrawVideo(QPaintEvent* event); 

	long long m_iResID;
	yuvFrameBuf* m_pYuvFrameBuf;
	QPixmap m_pixmapDraw;
	QPoint m_MousePressPos;    // 鼠标点击位置
	QPoint m_MouseMovePos;     // 鼠标移动位置
	bool   m_bMousePressed;    // 鼠标是否按下
	bool   m_bMouseResizePressed;  // 设置大小的按下
	int m_FailPaintCount;		// 因为m_pYuvFrameBuf内存中无图片帧导致播放失败的次数

	QMutex setYuvFrameBufMutex;
};
#endif // VPLAYWINDOW_H
