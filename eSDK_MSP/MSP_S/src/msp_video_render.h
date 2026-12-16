#ifndef MSP_VIDEO_RENDER_H
#define MSP_VIDEO_RENDER_H
#pragma once
#include <string>
#define WIN32_LEAN_AND_MEAN
#include <Windows.h>
#ifdef HAVE_STRINGS_H
#undef HAVE_STRINGS_H
#endif
#include "SDL.h"
#include "mediamanager.h"
#include "msp_common_def.h"
#include <boost/thread/mutex.hpp>
#include <boost/thread/condition_variable.hpp>
#include "sharememory/Sharedmemory.h"
#include "Synchapi.h"


class yuvFrameBuf;
class SslSession;
class NormalSession;
class MspVideoProjector;
class VideoRenderPlayer;
class MspVideoProjector:public VideoRenderer64
{
public:
	MspVideoProjector();
	MspVideoProjector(const MSISDN64& resId);
	virtual ~MspVideoProjector();

	// 设置视频帧尺寸.
	virtual void SetSize(int width, int height, int reserved);


	//设置视频帧对应的主、被叫侧用户Id
	virtual void SetResourceID(MSISDN64 userId, MSISDN64 peerUserId);

	//获取视频帧对应的主、被叫侧用户Id
	virtual void GetResourceID(MSISDN64 &userId, MSISDN64 &peerUserId);


	// 设置render所服务的videochannel
	virtual void SetVideoChannel(void* vc);

	// 绘制当前YUV视频帧.非const表示可能会修改YuvFrame的方向，对称性等
	virtual bool RenderYUVFrame(YuvFrame* frame, MSISDN64 physicalRid);

	virtual RenderControl* getRenderControl();
	virtual MSISDN64 getPhysical();
	virtual MSISDN64 getLogical();
	virtual void	 stopRendering();

    void PPAPIHanldeData(YuvFrame* frame);
	int GetRenderPlayerNum();
	bool InstallVideoRenderPlayer(int cid, VideoRenderPlayer* pVideoRenderPlayer);
	bool UninstallVideoRenderPlayer(int cid, VideoRenderPlayer* pVideoRenderPlayer);
	bool IsCreateVideoChannelCid(int cid);

private:
    bool isDspAttach;

    MSISDN64 userId;
    MSISDN64 peerUserId;
	MSISDN64 resID;

	SharedMemory* remoteSharedMemory;	// ppapi中，远端视频流对应的共享内存
	SharedMemory* localSharedMemory;	// ppapi中，本机摄像头视频流对应的共享内存

	int m_oriCid;						// 标注哪一个cid创建的视频通道(VideoChannelMS2)

	boost::mutex mutexVideoRenderPlayerChange;		// 修改VideoRenderPlayer时加锁。
	int m_RenderPlayerNum;							// 当前视频源有多少个播放器使用
	VideoRenderPlayer *m_RenderPlayerList[RENDERPLAYERS_MAX_LIST_SIZE];
	
};
#endif
