/********************************************************************
Copyright 2012,TD-Tech. Co., Ltd.
Filename:    vplaylet.cpp
Author:      caohui
Created:     2021/12/16 18:30
Description: 视频播放显示小窗格
*********************************************************************/
#include <QVBoxLayout>
#include <QPainter>
#include <QOpenGLWidget>
#include <QApplication>
#include "vplaywindow.h"
#include "video/vtoolpanel.h"
#include "mediasdk/yuvframeBuffer.h"
#include "customControls/CustomBackgroundWidget.h"

#include "common/log/logsrv.h"
#include "common/msp_common_def.h"

#include <QOpenGLTexture>
#include <QOpenGLBuffer>
#include <QMouseEvent>
#include <QPushButton>

const int MAX_WIDTH = 16;
const int MAX_HEIGHT = 16;
const int LB_SEPARATOR_W = 2;
namespace {
    const QString BACKGROUND_COLOR_N = "#414141";
    const QString BACKGROUND_COLOR_H = "#121213";
    const QString BACKGROUND_COLOR_H_GIRL = "#5e7491";
}
VPlayWindow::VPlayWindow(long long resID, YuvFrame* frame, QWidget* parent) :QOpenGLWidget(parent)
, m_YuvFrame(frame)
, m_Cid(resID)
{
	setWindowFlags(Qt::FramelessWindowHint | Qt::BypassWindowManagerHint);// Qt::WindowStaysOnTopHint | Qt::Tool |
	textureUniformY = 0;
	textureUniformU = 0;
	textureUniformV = 0;
	id_y = 0;
	id_u = 0;
	id_v = 0;
	m_pBufYuv420p = NULL;
	m_pVSHader = NULL;
	m_pFSHader = NULL;
	m_pShaderProgram = NULL;
	m_pTextureY = NULL;
	m_pTextureU = NULL;
	m_pTextureV = NULL;
	m_nVideoH = 0;
	m_nVideoW = 0;
}

VPlayWindow::~VPlayWindow()
{
	if ((NULL != m_YuvFrame)&&(NULL != m_YuvFrame->planes[0])) {
		delete[]m_YuvFrame->planes[0];
	}
}

void VPlayWindow::playFrame()
{
	//刷新界面,触发paintGL接口
	if (NULL != m_YuvFrame) {
		update();
	}else {
		MSP_LOG_INFO << "VPlayWindow::playFrame() failure, m_YuvFrame is NULL";
	}
	return;
}
void VPlayWindow::setYuvFrame(YuvFrame* frame)
{
	m_YuvFrame = frame;
	if (NULL != frame) {
		m_nVideoW = m_YuvFrame->w;
		m_nVideoH = m_YuvFrame->h;
		m_pBufYuv420p = m_YuvFrame->planes[0];
	}
}
void VPlayWindow::initializeGL()
{
	initializeOpenGLFunctions();
	glEnable(GL_DEPTH_TEST);
	//现代opengl渲染管线依赖着色器来处理传入的数据
	//着色器：就是使用openGL着色语言(OpenGL Shading Language, GLSL)编写的一个小函数,
	//GLSL是构成所有OpenGL着色器的语言,具体的GLSL语言的语法需要读者查找相关资料
	//初始化顶点着色器 对象
	m_pVSHader = new QOpenGLShader(QOpenGLShader::Vertex, this);
	//顶点着色器源码
	const char* vsrc = "attribute vec4 vertexIn; \
    attribute vec2 textureIn; \
    varying vec2 textureOut;  \
    void main(void)           \
    {                         \
        gl_Position = vertexIn; \
        textureOut = textureIn; \
    }";
	//编译顶点着色器程序
	bool bCompile = m_pVSHader->compileSourceCode(vsrc);
	if (!bCompile)
	{
	}
	//初始化片段着色器 功能gpu中yuv转换成rgb
	m_pFSHader = new QOpenGLShader(QOpenGLShader::Fragment, this);
	//片段着色器源码
	const char* fsrc = "varying vec2 textureOut; \
    uniform sampler2D tex_y; \
    uniform sampler2D tex_u; \
    uniform sampler2D tex_v; \
    void main(void) \
    { \
        vec3 yuv; \
        vec3 rgb; \
        yuv.x = texture2D(tex_y, textureOut).r; \
        yuv.y = texture2D(tex_u, textureOut).r - 0.5; \
        yuv.z = texture2D(tex_v, textureOut).r - 0.5; \
        rgb = mat3( 1,       1,         1, \
                    0,       -0.39465,  2.03211, \
                    1.13983, -0.58060,  0) * yuv; \
        gl_FragColor = vec4(rgb, 1); \
    }";
	//将glsl源码送入编译器编译着色器程序
	bCompile = m_pFSHader->compileSourceCode(fsrc);
	if (!bCompile)
	{
	}
#define PROGRAM_VERTEX_ATTRIBUTE 0
#define PROGRAM_TEXCOORD_ATTRIBUTE 1
	//创建着色器程序容器
	m_pShaderProgram = new QOpenGLShaderProgram;
	//将片段着色器添加到程序容器
	m_pShaderProgram->addShader(m_pFSHader);
	//将顶点着色器添加到程序容器
	m_pShaderProgram->addShader(m_pVSHader);
	//绑定属性vertexIn到指定位置ATTRIB_VERTEX,该属性在顶点着色源码其中有声明
	m_pShaderProgram->bindAttributeLocation("vertexIn", ATTRIB_VERTEX);
	//绑定属性textureIn到指定位置ATTRIB_TEXTURE,该属性在顶点着色源码其中有声明
	m_pShaderProgram->bindAttributeLocation("textureIn", ATTRIB_TEXTURE);
	//链接所有所有添入到的着色器程序
	m_pShaderProgram->link();
	//激活所有链接
	m_pShaderProgram->bind();
	//读取着色器中的数据变量tex_y, tex_u, tex_v的位置,这些变量的声明可以在
	//片段着色器源码中可以看到
	textureUniformY = m_pShaderProgram->uniformLocation("tex_y");
	textureUniformU = m_pShaderProgram->uniformLocation("tex_u");
	textureUniformV = m_pShaderProgram->uniformLocation("tex_v");
	// 顶点矩阵
	static const GLfloat vertexVertices[] = {
		-1.0f, -1.0f,
		 1.0f, -1.0f,
		 -1.0f, 1.0f,
		 1.0f, 1.0f,
	};
	//纹理矩阵
	static const GLfloat textureVertices[] = {
		0.0f,  1.0f,
		1.0f,  1.0f,
		0.0f,  0.0f,
		1.0f,  0.0f,
	};
	//设置属性ATTRIB_VERTEX的顶点矩阵值以及格式
	glVertexAttribPointer(ATTRIB_VERTEX, 2, GL_FLOAT, 0, 0, vertexVertices);
	//设置属性ATTRIB_TEXTURE的纹理矩阵值以及格式
	glVertexAttribPointer(ATTRIB_TEXTURE, 2, GL_FLOAT, 0, 0, textureVertices);
	//启用ATTRIB_VERTEX属性的数据,默认是关闭的
	glEnableVertexAttribArray(ATTRIB_VERTEX);
	//启用ATTRIB_TEXTURE属性的数据,默认是关闭的
	glEnableVertexAttribArray(ATTRIB_TEXTURE);
	//分别创建y,u,v纹理对象
	m_pTextureY = new QOpenGLTexture(QOpenGLTexture::Target2D);
	m_pTextureU = new QOpenGLTexture(QOpenGLTexture::Target2D);
	m_pTextureV = new QOpenGLTexture(QOpenGLTexture::Target2D);
	m_pTextureY->create();
	m_pTextureU->create();
	m_pTextureV->create();
	//获取返回y分量的纹理索引值
	id_y = m_pTextureY->textureId();
	//获取返回u分量的纹理索引值
	id_u = m_pTextureU->textureId();
	//获取返回v分量的纹理索引值
	id_v = m_pTextureV->textureId();
	glClearColor(0.3, 0.3, 0.3, 0.0);//设置背景色
}

void VPlayWindow::resizeGL(int w, int h)
{
	if (h == 0)// 防止被零除
	{
		h = 1;// 将高设为1
	}
	//设置视口
	glViewport(0, 0, w, h);
}

void VPlayWindow::paintGL()
{
	//加载y数据纹理
	 //激活纹理单元GL_TEXTURE0
	glActiveTexture(GL_TEXTURE0);
	//使用来自y数据生成纹理
	glBindTexture(GL_TEXTURE_2D, id_y);
	//使用内存中m_pBufYuv420p数据创建真正的y数据纹理
	glTexImage2D(GL_TEXTURE_2D, 0, GL_RED, m_nVideoW, m_nVideoH, 0, GL_RED, GL_UNSIGNED_BYTE, m_pBufYuv420p);
	glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
	glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
	glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
	glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
	//加载u数据纹理
	glActiveTexture(GL_TEXTURE1);//激活纹理单元GL_TEXTURE1
	glBindTexture(GL_TEXTURE_2D, id_u);
	glTexImage2D(GL_TEXTURE_2D, 0, GL_RED, m_nVideoW / 2, m_nVideoH / 2, 0, GL_RED, GL_UNSIGNED_BYTE, (char*)m_pBufYuv420p + m_nVideoW * m_nVideoH);
	glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
	glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
	glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
	glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
	//加载v数据纹理
	glActiveTexture(GL_TEXTURE2);//激活纹理单元GL_TEXTURE2
	glBindTexture(GL_TEXTURE_2D, id_v);
	glTexImage2D(GL_TEXTURE_2D, 0, GL_RED, m_nVideoW / 2, m_nVideoH / 2, 0, GL_RED, GL_UNSIGNED_BYTE, (char*)m_pBufYuv420p + m_nVideoW * m_nVideoH * 5 / 4);
	glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
	glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
	glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
	glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
	//指定y纹理要使用新值 只能用0,1,2等表示纹理单元的索引，这是opengl不人性化的地方
	//0对应纹理单元GL_TEXTURE0 1对应纹理单元GL_TEXTURE1 2对应纹理的单元
	glUniform1i(textureUniformY, 0);
	//指定u纹理要使用新值
	glUniform1i(textureUniformU, 1);
	//指定v纹理要使用新值
	glUniform1i(textureUniformV, 2);
	//使用顶点数组方式绘制图形
	glDrawArrays(GL_TRIANGLE_STRIP, 0, 4);
	return;
}

VRegionZoomInWindow::VRegionZoomInWindow(long long resID, QWidget* parent) :QWidget(parent)
	, m_pYuvFrameBuf(NULL)
	, m_iResID(resID)
	, m_bMousePressed(false)
	, m_bMouseResizePressed(false)
	, m_FailPaintCount(0)
{
	setWindowFlags(Qt::FramelessWindowHint | Qt::BypassWindowManagerHint| Qt::Tool);// | Qt::WindowStaysOnTopHint 
}

VRegionZoomInWindow::~VRegionZoomInWindow()
{
	;
}

void VRegionZoomInWindow::pixmapDrawVideo(QPaintEvent* event)
{
	QPainter painter(this);
	if (NULL == m_pYuvFrameBuf) {
		MSP_LOG_ERROR << "VRegionZoomInWindow::paintEvent videoRender is NULL";
		event->ignore();
		return;
	}
	ImageWrapper* m_imagePic = m_pYuvFrameBuf->peek_picbuf();
	if ((NULL == m_imagePic) || (NULL == m_imagePic->_rawdata) || (true != m_imagePic->done))
	{
		m_FailPaintCount++;
		m_FailPaintCount %= 100;
		if (0 == m_FailPaintCount) {
			MSP_LOG_ERROR << "[VRegionZoomInWindow] paintEvent Failed 100 times, due to empty buffer for " << m_iResID;
		}
		event->ignore();
		return;
	}

	if (m_imagePic->m_bImageValidFlag)
	{
		bool bRetFlag;
		uint uiDataBufLen = (m_imagePic->w) * (m_imagePic->h) * 3 + sizeof(BITMAPINFOHEADER) + sizeof(BITMAPFILEHEADER);
		bRetFlag = m_pixmapDraw.loadFromData(m_imagePic->_rawdata, uiDataBufLen, "BMP");
		if (true != bRetFlag)
		{
			MSP_LOG_DEBUG << "VRegionZoomInWindow::paintEvent---> failed";
			event->ignore();
			return;
		}
		QRect rcTarget(0, 0, this->width(), this->height());
		//rcTarget = calcTargetPaintRect(m_pixmapDraw.size());
		//将原窗口视频画面播放到小窗口中
		painter.drawPixmap(rcTarget, m_pixmapDraw);
	}
	else
	{
		MSP_LOG_DEBUG << "VRegionZoomInWindow::paintEvent--->[Video] Current video image is invalid for ISDN:" << m_iResID;
		event->ignore();
	}
	m_pYuvFrameBuf->release_picbuf();
}

void VRegionZoomInWindow::paintEvent(QPaintEvent* event)
{
	pixmapDrawVideo(event);
}

QRect VRegionZoomInWindow::calcTargetPaintRect(QSize imgsize, bool bRotateFlag)
{
	//先旋转图像本身，获取旋转后的坐标
	if (bRotateFlag)
	{
		int iImageWidth = imgsize.width();
		int iImageHeight = imgsize.height();
		imgsize.setWidth(iImageHeight);
		imgsize.setHeight(iImageWidth);
	}

	//将旋转后图像缩放到显示区域，获取到正确的目标坐标
	QSize szNewSize = scale(imgsize, size());
	int iNewWidth = szNewSize.width();
	int iNewHeight = szNewSize.height();

	if (bRotateFlag)
	{
		int temp = iNewWidth;
		iNewWidth = iNewHeight;
		iNewHeight = temp;
	}

	unsigned int disWidth = (width() > iNewWidth) ? (width() - iNewWidth) : 1;
	unsigned int disHeight = (height() > iNewHeight) ? (height() - iNewHeight) : 1;
	int iLeftX = rect().left() + (disWidth >> 1);
	int iTopY = rect().top() + (disHeight >> 1);

	return QRect(iLeftX, iTopY, iNewWidth, iNewHeight);
}

QSize VRegionZoomInWindow::scale(QSize src, QSize dst, Qt::AspectRatioMode iRatioMode)
{
	//缩放并保持宽高比
	QSize newSize = src;
	newSize.scale(dst, iRatioMode);
	newSize.rwidth() = qMax(newSize.width(), 1);
	newSize.rheight() = qMax(newSize.height(), 1);

	return newSize;
}

void VRegionZoomInWindow::mousePressEvent(QMouseEvent* event)
{
	if (event->button() == Qt::LeftButton &&
		this->rect().contains(event->globalPos() - this->frameGeometry().topLeft()))
	{
		m_MousePressPos = event->globalPos();
		m_bMousePressed = true;
	}

	event->ignore();    //表示不在继续向下传递事件，其他的控件不可以去获取
}

void VRegionZoomInWindow::mouseReleaseEvent(QMouseEvent* event)
{
	if (true == m_bMousePressed) {
		//this->move(this->pos() + m_MousePressPos - m_MouseMovePos);
		m_bMousePressed = 0;
	}
	event->ignore();
}

void VRegionZoomInWindow::mouseMoveEvent(QMouseEvent* event)
{
	m_MouseMovePos = event->globalPos();
	
	if (m_bMousePressed)//鼠标按下移动
	{
		QRect qRect = ((QWidget*)parent())->rect();
		qRect.setX(qRect.x() + this->width() + this->width());
		qRect.setY(qRect.y() + this->height() + this->height());
		if (qRect.contains(m_MouseMovePos - ((QWidget*)parent())->frameGeometry().topLeft() + QPoint(this->width(), this->height())))
		{
			this->move(this->pos() + m_MouseMovePos - m_MousePressPos);
			m_MousePressPos = m_MouseMovePos;
		}
	}
	event->ignore();
}

void VRegionZoomInWindow::setYuvFrameBuf(yuvFrameBuf* value)
{
	m_pYuvFrameBuf = value;
}

bool VRegionZoomInWindow::isNullYuvFrameBuf()
{
	bool bRet = true;
	if (NULL != m_pYuvFrameBuf) {
		bRet = false;
	}
	return bRet;
}