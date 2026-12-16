#ifndef MSP_VIDEO_PUSH_FLOW_PLAYER_H
#define MSP_VIDEO_PUSH_FLOW_PLAYER_H
#pragma once

#include <string>
#include <memory>
#include <atomic>
#include <thread>

#define WIN32_LEAN_AND_MEAN
#include <Windows.h>

#ifdef HAVE_STRINGS_H
#undef HAVE_STRINGS_H
#endif

#include "Synchapi.h"
#include "media_util.h"
#include "mediamanager.h"
#include "render_player.h"
#include "msp_common_def.h"
#include "msp_service_media.h"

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
	std::shared_ptr<yuvFrameBuf> getYuvFrameBufShared();
	virtual void startPlay();							// 开始播放
	virtual void stopPlay();							// 停止播放
	virtual void endPlay();								// 结束播放

private:
	bool m_isFirstFrame;

public:
	int CoverAttachYUV(YuvFrame* frame, uint8_t* pAttach, int xPos, int yPos, int attW, int attH);
	void WriteWssflow(YuvFrame* frame, int type = 0);//type 0：业务对端视频画面 1：本地摄像头画面
	void SendWssflowThread();
	void setFmtType(std::string fmtType, int width = -1, int height = -1);
	void SetPara(MspServiceMedia *pMS, int cid);

public:
	boost::mutex mutexChangeFmtType;
	std::shared_ptr<yuvFrameBuf> m_pYuvFrameBuf;				// video frame buffer (shared, released by in-flight writes)
	bool isStartWssSend;//websocket 数据发送线程管理
	bool m_bStartPlaySuccess;		// startPlay created the wssflow send thread successfully

private:





	SslSession* pWssflowSslSession;
	NormalSession* pWssflowNormalSession;
	int m_iWssflowRecvYuvCount;
	int m_iWssflowWriteFailCount;	//wssflow缓存获取失败的次数，失败一般为wssflow发送的网络卡或网络负载过大，导致缓存数据积压
	int m_iWssflowReadQueueYuvCount;
	int m_iWssflowReadDataFailCount;
	int m_iWssflowSendCount;
	int m_iWssflowDiscardStatistic;

	int m_fmtWidth;		//wssflow 推送的YUV数据的宽
	int m_fmtHeight;	//wssflow 推送的YUV数据的高
	unsigned char* m_pLastYuvData;		//最后一帧对端视频画面数据
	unsigned char* m_pLastLocalYuvData;	//最后一帧本地摄像头画面数据
	int m_iwssflowPort;		//wssflow使用的websocket端口
	MspServiceMedia *pMspServ;
	int resID;
	int iLCameraPicW; // 记录本地摄像头的实际宽
	int iLCameraPicH; // 记录本地摄像头的实际高
	int iSendWidth;
	int iSendHeight;

	// 9.2 send thread lifecycle: created in startPlay, joined in endPlay/destructor
	std::shared_ptr<std::atomic<bool>> m_pSendThreadAlive;
	std::atomic<bool> m_bSendThreadExit;
	std::thread m_sendThread;
	int m_iConsecutiveSendFailCount;
	bool m_bYuvSessionSeen;
	void requestSendThreadExit();
	void joinSendThread();
};


#endif
