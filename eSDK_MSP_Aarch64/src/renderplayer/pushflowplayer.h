#ifndef MSP_VIDEO_PUSH_FLOW_PLAYER_H
#define MSP_VIDEO_PUSH_FLOW_PLAYER_H
#pragma once

#include <string>
#ifdef HAVE_STRINGS_H
#undef HAVE_STRINGS_H
#endif

//#include "Synchapi.h"
#include "media_util.h"
#include "mediamanager.h"
#include "render_player.h"
#include "common/msp_common_def.h"
#include "common/mutex_locker.h"

#include <boost/thread/mutex.hpp>
#include <boost/thread/condition_variable.hpp>


class yuvFrameBuf;
class PushflowRenderPlayer : public VideoRenderPlayer
{
public:
	PushflowRenderPlayer(int type, int cid, long long userId = 0, long long peerUserId = 0);
	~PushflowRenderPlayer();

	virtual bool PlayYUVFrame(YuvFrame* frame, MSISDN64 physicalRid);
	virtual yuvFrameBuf* getYuvFrameBufPtr();
	virtual void startPlay();							// 开始播放
	virtual void stopPlay();							// 停止播放
	virtual void endPlay();								// 结束播放

private:
	yuvFrameBuf* m_pYuvFrameBuf;						// 视频画面缓存器

public:
	int CoverAttachYUV(YuvFrame* frame, uint8_t* pAttach, int xPos, int yPos, int attW, int attH);
	void WriteWssflow(YuvFrame* frame, int type = 0, bool bProduceFrame = true);//type 0：业务对端视频画面 1：本地摄像头画面
	void SendWssflowThread();
	void setFmtType(std::string fmtType, int width = -1, int height = -1);
    void StoreLastRemoteYuv(YuvFrame* frame);
public:

private:


	SnapShotSemaphora snapShotSemaphora;

	boost::mutex mutexChangeFmtType;


	SslSession* pWssflowSslSession;
	NormalSession* pWssflowNormalSession;
	bool isStartWssSend;//websocket 数据发送线程管理
	int m_iWssflowWriteFailCount;	//wssflow缓存获取失败的次数，失败一般为wssflow发送的网络卡或网络负载过大，导致缓存数据积压
	int m_iWssflowReadFailCount;
	int m_iWssflowSendCount;
	int m_iWssflowDiscardStatistic;

	int m_fmtWidth;		//wssflow 推送的YUV数据的宽
	int m_fmtHeight;	//wssflow 推送的YUV数据的高
	unsigned char* m_pLastYuvData;		//最后一帧对端视频画面数据
	unsigned char* m_pLastLocalYuvData;	//最后一帧本地摄像头画面数据
	long long m_iLastLocalFrameMs;	// 最近一次本地摄像头帧到达时间(ms)
    int m_iwssflowPort;		//wssflow使用的websocket端口
};


#endif
