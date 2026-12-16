#ifndef MSP_QT_WINDOW_PLAYER_H
#define MSP_QT_WINDOW_PLAYER_H

#pragma once

#include <string>


#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <Windows.h>
#endif

#ifdef HAVE_STRINGS_H
#undef HAVE_STRINGS_H
#endif

#include "SDL.h"
#include "Synchapi.h"
#include "mediamanager.h"
#include "render_player.h"
#include "util/Singleton.h"
#include "msp_common_def.h"

#include <boost/thread/mutex.hpp>
#include <boost/thread/condition_variable.hpp>

class MspVideoDsp : public std::enable_shared_from_this<MspVideoDsp>
{
public:
	MspVideoDsp(HWND handle);
	~MspVideoDsp();
	void PlayVideoStream(const YuvFrame* frame);
	void PlayVideoStreamAttach(const YuvFrame* frame);
	SDL_Texture* CreateTexture(const YuvFrame* frame);

	void GetOutDspPosition(SDL_Rect& DspRect);
	void ResReset();
	void DestoryAttachTexture();
	HWND GetwinHandle();
	void SetIsNeedPostCloseMessage(bool bValue);
private:
	void AdjustAttachRect();
	void AdjustOutRect(SDL_Rect& srcRect, SDL_Rect& dstRect, SDL_Rect& outRect);
	void UpdateDstRect();
	SDL_Window* sdlWindow;
	SDL_Renderer* sdlRenderer;
	SDL_Surface* bkgdImage;
	SDL_Texture* sdlTexture;
	SDL_Texture* attachTexture;
	SDL_Texture* bkgdTexture;
	HWND  winHandle;
	SDL_Rect remoteRect = { 0 };
	SDL_Rect localRect = { 0 };
	SDL_Rect dstRect = { 0 };
	SDL_Rect outRect = { 0 };
	SDL_Rect attachRect = { 0 };

	boost::mutex mutexDsp;
	boost::condition_variable bkgdCond;
	bool bNeedPostCloseMessage;

};

class yuvFrameBuf;
class QtWindowRenderPlayer : public VideoRenderPlayer
{
public:
	QtWindowRenderPlayer(int type, int cid = 0, long long userId = 0, long long peerUserId = 0);
	~QtWindowRenderPlayer();

	// 绘制当前YUV视频帧.非const表示可能会修改YuvFrame的方向，对称性等
	virtual bool PlayYUVFrame(YuvFrame* frame, MSISDN64 physicalRid);	// 视频播放
	virtual yuvFrameBuf* getYuvFrameBufPtr();							// 获取视频画面缓存器
	virtual void startPlay();											// 开始播放
	virtual void stopPlay();											// 停止播放
	virtual void endPlay();												// 结束播放
		
	void	getPicSize(int& width, int& height);	// 获取当前视频帧尺寸.	

	void	SetRegionZoomInStart(bool value);		// 开始区域放大功能
	void	setZoomInRegion(float  xPer, float  yPer, float widthPer, float heightPer);	// 设置放大区域位置
	int		CutBandYUV(YuvFrame* frame);			// 截取原始视频画面中选中的区域（待放大区域），更新原始画面为截取区域画面

	//渲染器（SDL实现）管理
	void	CreatePlayDrive(HWND winHandle, bool isShowLocalImage = true);	// 创建渲染器
	void	DeletePlayDrive();												// 删除渲染器

private:

	void	StartZoomInRegion(YuvFrame* frame);	// 启动区域放大功能

	yuvFrameBuf*	m_pYuvFrameBuf;		// 视频画面缓存器
	MspVideoDsp*	videoDsp;			// 渲染器（SDL）与视频窗口句柄绑定





	SnapShotSemaphora snapShotSemaphora;// 截图同步信号量
	boost::mutex mutexChangeFmtType;	// 修改分辨率同步锁
	int  zoomInRegion_x;				// 区域放大功能相关参数
	int  zoomInRegion_y;
	int  zoomInRegion_width;
	int  zoomInRegion_height;
	bool IsStartRegionZoomIn;			//true：启动区域放大；false：未启动区域放大
	bool m_bFlushVideoWindow;			//true：刷新一下视频窗口纹理；false：不刷新视频窗口纹理
	unsigned char* pzoomInRegionYuvFrameBuf; //区域截取后的YuvFrame存储位置
};

#endif
