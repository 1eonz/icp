#ifndef MSP_VIDEO_RENDER_PLAYER_H
#define MSP_VIDEO_RENDER_PLAYER_H

#pragma once

#include <string>
#ifdef HAVE_STRINGS_H
#undef HAVE_STRINGS_H
#endif

#include "mediamanager.h"
#include "mediasdk/yuvframeBuffer.h"
#include "common/msp_common_def.h"
#include "common/mutex_locker.h"
#include "common/semaphore.h"

#include <boost/thread/mutex.hpp>
#include <boost/thread/condition_variable.hpp>


/********************************************************************
className		: 	VideoRenderPlayer
author			:	caohui
created		    :	2022/6/6
description		:	抽象类，视频流播放器
					提供接口：开始播放、结束播放、视频播放、获取视频截图数据；
					实现功能：暂停切换播放、视频截图并保存、获取截图默认保存路径、视频流关联业务id/用户id/对端id、支持配置是否播放本地摄像头画面、获取流宽高
copyright		:	Copyright (C) 2022-2030
history			:	2020/6/6 初始版本
*********************************************************************/
class VideoRenderPlayer
{
public:
	VideoRenderPlayer(int type, int cid = 0, long long userId = 0, long long peerUserId = 0);
	virtual ~VideoRenderPlayer();

	virtual bool PlayYUVFrame(YuvFrame* frame, MSISDN64 physicalRid) = 0;	// 视频播放
	virtual yuvFrameBuf* getYuvFrameBufPtr() = 0;							// 获取视频画面缓存器
	virtual void startPlay() = 0;											// 开始播放
	virtual void stopPlay() = 0;											// 停止播放
	virtual void endPlay() = 0;												// 结束播放

	virtual void pausePlay();                         // 暂停切换播放
    virtual void switchWindow();		// 画面切换状态：true-已切换（本地为主画面）；false-未切换（远端为主画面）
	bool BeforePlayYUVFrame(YuvFrame* frame, MSISDN64 physicalRid);
	void setShowVideoConfLocalWindowFlag(bool bVal);
	int  getPlayerType();

	void setResID(int iResID);					// 设置视频帧对应的业务唯一ID(cid)
	int	getResID();								// 获取视频窗口的额业务唯一Id(cid)
	void setBothSidesUserId(long long userId, long long peerUserId);	// 设置jssdk登录用户、对端ID
	long long getUserId();						// 获取jssdk登录用户ID
	long long getPeerUserId();					// 获取对端ID
	//int	snapshot(std::string& snapshotPath, std::string& snapshotFormat, int iOpcode = SnapShotOpt_SaveNow);	// 截图
	//int	saveSnapshot(std::string& snapshotPath, std::string& snapshotFormat);									// 保存截图
	//std::string GetSnapshotPath(std::string& path);		// 获取截图存储的默认路径
	YuvFrame* getSnapShotYuvFrame();					// 获取截图当前帧图像数据
	void setVideoResizeMode(int mode) {
		m_videoResizeMode = mode;
	}
	void setIsHDVideoMode(bool value) {
		m_bIsHDVideoMode = value;
	}

	bool	m_bStopFlag;	// 停止播放标记
	int		m_iPlayerType;	// 1：QtWindow show； 2：Websocket push flow;
	int		m_width;		// 图像宽度
	int		m_height;		// 图像高度
	int		m_resID;		// 播放器对应的业务cid（具有唯一性）
	long long m_PeerUserId;	// 业务对端账号
	long long m_UserId;		// jssdk登录用户ID
	bool	m_bIsShowVideoConfLocalWindow;	// 是否允许显示本地摄像头画面
	YuvFrame m_snapShotYuvFrame;			// 截图对应的Yuv数据
	bool	IsSetSnapShot;	// true：启动截图；false：未启动截图

	bool    m_bSwitchWindow;	// 画面切换状态：true-已切换（本地为主画面）；false-未切换（远端为主画面）
    boost::mutex mutexOneFramePlay;		// 视频图像单帧VideoRenderPlayer使用时加锁，保证视频结束、截图时上一帧已经完成使用。
	SnapShotSemaphora snapShotSemaphora;
protected:
	int m_videoResizeMode;
	bool m_bIsHDVideoMode;
};

class VideoRenderPlayerManager
{
public:
	VideoRenderPlayerManager();
	~VideoRenderPlayerManager();
	VideoRenderPlayer* getVideoRenderPlayer(int cid);
	bool deleteVideoRenderPlayer(int cid);
	bool addVideoRenderPlayer(int cid, VideoRenderPlayer *pVideoRenderPlayer);

	static VideoRenderPlayer* CreateVideoRenderPlayer(int type, int cid, long long userId = 0, long long peerUserId = 0);//type说明 1：QtWindow show(视频窗口显示)； 2：Websocket push flow(推流给前端显示);
private:
	std::map<int, VideoRenderPlayer*> m_Cid2VideoRenderPlayerMap;
};

#endif
