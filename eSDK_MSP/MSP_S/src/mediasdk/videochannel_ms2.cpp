/********************************************************************
Copyright 2012,TD-Tech. Co., Ltd.
Filename:    videochannel_ms2.cpp
Author:      Wang Kai
Created:     2012/09/12 14:50
Description:  基于MediaStream2(in Linphone)的 VideoChannel 实现类,包括视频及其伴音
              主要借助于 MediaStream2中的audiostream 和 videostream 结构及相应的函数来实现
               并通过MediaManager 接口提供的VideoRenderer 和 VideoCapturer 来和GUI层交互
*********************************************************************/

#include "mediamanager.h"
#include "mediachannel_ms2.h"
#include "media_log.h"
#include "lpconfig.h"
#include "media_common.h"

#include <ortp/b64.h>
#include "media_util.h"
#include "kmc_rtp_module.h"
#include "mediastreamer2/msrtp.h"
#include "mediastreamer2/msvideo.h"
#include "voicechannel_ms2.h"

/*video payload type*/
#define H264_PAYLOAD_TYPE 102
#include "media_common.h"
#include <stdarg.h>

#include "RecordAPI.h"
#include "rec_context_itf.h"
#include "media_macro.hpp"
#include "StringUtil.h"
using namespace ubp::dc::rec;

VideoChannelMS2::VideoChannelMS2(MSISDN64 ridLogical, MSISDN64 ridPhysical)
{
    ridLogical_  = ridLogical;
    ridPhysical_ = ridPhysical;
    is_recording_ = false;
    voice_channel_ = NULL;
    rec_session_id_ = -1;

    video_stream_ = NULL;
    renderer_     = NULL;
	renderer64_   = NULL;
    mm        = NULL;
	mm64      = NULL;
    m_profile = NULL;
    active_ = false;

	//[TDTECH-jinglai.li-20151202]{
    // add for encryption
    mEncryptionType = ENCRYPTION_GETKEY_FROMLOCAL;
    mEnableEncryption = false;
	mEncryptionIndex = 0;
    //[TDTECH-jinglai.li-20151202]{

    // === KMC 加密初始化（新增） ===
    m_useKmcEncryption = false;
    m_kmcSessionId = 0;
    m_kmcModule = nullptr;

	natProbeThread = NULL;
	natMutex = NULL;

	stopCallback = NULL;
	callbackId = -1;

	SpsPpsCallback = NULL;

	videPalyload = 0;
	_videoType = 0;
	mediaDataCallbakFuncPtr = nullptr;
    mediaDataSwitch = 0;    // 默认为 0 是 关闭透传, 1为开启透传
	m_mtu = 0;              // RTP MTU 默认值：0=未配置
	openFilter = 1;
	m_WinWidth = 0;
	m_WinHeight = 0;
}

/*
    静态方法生成一个VideoChannel对象，实现calloperation 对象 和 videochannel 对象之间解耦
    未来VideoChannel对象可以交由一个独立的工厂类来管理
    CallInfo* : 保留供未来扩展用
    ridRender：　需要绘制视频的远端ｒｅｓｏｕｒｃｅｉｄ
*/
VideoChannelMS2 *VideoChannelMS2::new_VideoChannel(MSISDN64 ridLogical, MSISDN64 ridPhysical)
{
    VideoChannelMS2 *aChannel = new VideoChannelMS2(ridLogical, ridPhysical);
    return aChannel;
}

VideoChannelMS2::~VideoChannelMS2()
{
    //do nothing personally
}

void VideoChannelMS2::SetVideoRender(VideoRenderer *render)
{
    renderer_ = render;
}

void VideoChannelMS2::SetVideoRender64(VideoRenderer64 *render)
{
    renderer64_ = render;
}

VideoRenderer64* VideoChannelMS2::GetVideoRender64() {
	return renderer64_;
}

void VideoChannelMS2::SetMediaManager(MediaManager *mm_)
{
    mm = mm_;
}

void VideoChannelMS2::SetMediaManager64(MediaManager64 *mm_)
{
    mm64 = mm_;
}

//[TDTECH-jinglai.li-20151202]{
// add for encryption
void VideoChannelMS2::setEncrypTionType(int encrypType)
{
	mEncryptionType = encrypType;
}

void VideoChannelMS2::setEncrypTionKeyIndex(int encrypIndex)
{
	mEncryptionIndex = encrypIndex;
}

void VideoChannelMS2::enableEncryption()
{
	mEnableEncryption = true;
}

void VideoChannelMS2::disableEncryption()
{
	mEnableEncryption = false;
}
//[TDTECH-jinglai.li-20151202]{

void VideoChannelMS2::registerErrorCallback(VideoStopCallback callback, int bid)
{
	stopCallback = callback;
	callbackId = bid;
}

/*
  RenderCallback 函数
  调用renderer_->RenderFrame(VideoFrame*)交由GUI来输出视频
*/
void VideoChannelMS2::VideoChannelRenderCallback(void * /*user_pointer*/, const MSPicture * /*local_view*/, const MSPicture * /*remote_view*/)
{
    //!!!not implemented
    return;
}

/*
  RenderCallback 函数,专门用来处理YUV帧格式
  调用renderer_->RenderYUVFrame(YuvFrame*)交由GUI来输出视频
  local_view and remote_view 都是 const 参数类型， 由MediaStream 来控制其销毁
*/
void VideoChannelMS2::VideoChannelYuvRenderCallback(void *user_pointer, const MSPicture *local_view, const MSPicture *remote_view, const void *time_stat)
{
    try //按照wangkai要求，将try catch范围扩大 2013-06-17
    {
        VideoChannelMS2 *theChannel = reinterpret_cast<VideoChannelMS2 *>(user_pointer) ;
		VideoRenderer *theRender = theChannel->renderer_ ;
		VideoRenderer64 *theRender64 = theChannel->renderer64_ ;

		if(theRender == NULL && theRender64 == NULL)
        {
        	UBP_MEDIA_SDK_FATAL("RenderYUVFrame renderer_ is NULL");
            return;
        }
		
        if(remote_view == NULL)
        {
            //异常情况， 可能是连接中断
            //需要加入异常处理代码， 比如绘制本地图像
            if(local_view != NULL)
            {
                //theRender->RenderYUVFrame((YuvFrame*)local_view);
                UBP_MEDIA_SDK_FATAL("RenderYUVFrame local_view is not NULL");
                return;
            }
        }
        else
        {
            MSISDN64 physical;
			if(theRender != NULL)
			{
				physical = theRender->getPhysical();
				theRender->RenderYUVFrame((YuvFrame *)remote_view, physical, time_stat);
			}
			if(theRender64 != NULL)
			{
				physical = theRender64->getPhysical();
				theRender64->RenderYUVFrame((YuvFrame *)remote_view, physical, time_stat);
			}
	
			if (0 == remote_view->type) {
				theChannel->stopVideo_NAT_probe();
			}		
        }
    }
    catch(...)
    {
        UBP_MEDIA_SDK_FATAL("RenderYUVFrame exception.");
        return;
    }
}

//[TDTECH-jinglai.li-20150314]{
void VideoChannelMS2::VideoChannelFileFullCallBack(void *user_pointer,const void *filename)
{
	try
	{
		VideoChannelMS2 *theChannel = reinterpret_cast<VideoChannelMS2 *>(user_pointer) ;
		VideoRenderer *theRender = theChannel->renderer_ ;
		VideoRenderer64 *theRender64 = theChannel->renderer64_ ;

        if(theRender == NULL && theRender64 == NULL)
            return; 

		UBP_MEDIA_SDK_INFO("VideoChannelFileFullCallBack filename = "<<(char *)filename);
		if(theRender != NULL)
			theRender->notifyRecordFileFull(filename);
		if(theRender64 != NULL)
			theRender64->notifyRecordFileFull(filename);
	}
	catch(...)
	{
		UBP_MEDIA_SDK_FATAL("VideoChannelFileFullCallBack exception.");
        return;
	}
}
//[TDTECH-jinglai.li-20150314]}

void VideoChannelMS2::stopVideo_NAT_probe(bool wait_thread)
{
	if (natProbeThread == NULL)
	{
		return;
	}

	//Notify the probe thread to exit first.
	if (natMutex != NULL)
	{
		SetEvent(natMutex);
	}

	if (!wait_thread)
	{
		return;
	}

	//Wait for the probe thread to exit to avoid use-after-free of the RtpSession.
	//The probe thread waits with gapTime (10ms by default), so it exits right after SetEvent.
	::WaitForSingleObject(natProbeThread, INFINITE);

	CloseHandle(natProbeThread);
	natProbeThread = NULL;
	if (natMutex != NULL)
	{
		CloseHandle(natMutex);
		natMutex = NULL;
	}
	UBP_MEDIA_SDK_INFO("VideoChannelMS2::stopVideo_NAT_probe joined");
}

static void ChannelFrameCallback(FrameData *data, RtpRecvDataCallBackSession *session_info)
{
	SaveFrame((void*)data, (void*)session_info);
}

bool VideoChannelMS2::ConfigRecord(bool is_start, RtpRecvDataCallBackSession *session_info)
{
	if (!active_)
	{
		UBP_MEDIA_SDK_ERROR("VideoChannelMS2::build video not ready.");
		return false;
	}

	VideoStream *vs = this->video_stream_;
	if (!vs)
	{
		UBP_MEDIA_SDK_ERROR("VideoChannelMS2::ConfigRecord:vs is null");
		return false;
	}

	int res = 0;
	if (is_start)
	{
		res = ms_filter_call_method(vs->decoder, MS_DECODER_FILTER_SET_FRMAE_CALLBACK_FUN, ChannelFrameCallback);
		if (0 != res)
		{
			UBP_MEDIA_SDK_ERROR("VideoChannelMS2::ConfigRecord:start recording  MS_DECODER_FILTER_SET_FRMAE_CALLBACK_FUN set error.res = " << res);
			return false;
		}

		if (session_info)
		{
			res = ms_filter_call_method(vs->decoder, MS_DECODER_SET_FRMAE_CALLBACK_SESSION_INFO, session_info);
			if (0 != res)
			{
				UBP_MEDIA_SDK_ERROR("VideoChannelMS2::ConfigRecord:MS_DECODER_SET_FRMAE_CALLBACK_SESSION_INFO set error.res = " << res);
				return false;
			}
		}
		else
		{
			UBP_MEDIA_SDK_ERROR("VideoChannelMS2::ConfigRecord:session_info is null" << res);
			return false;
		}
	}
	else
	{
		RtpRecvDataCallBackSession info;
		info.media_type = -1;
		info.session_id = -1;
		info.stream_id = -1;

		res = ms_filter_call_method(vs->decoder, MS_DECODER_SET_FRMAE_CALLBACK_SESSION_INFO, &info);
		if (0 != res)
		{
			UBP_MEDIA_SDK_ERROR("VideoChannelMS2::ConfigRecord:stop recording MS_DECODER_SET_FRMAE_CALLBACK_SESSION_INFO set error." << res);
			return false;
		}

		res = ms_filter_call_method(vs->decoder, MS_DECODER_FILTER_SET_FRMAE_CALLBACK_FUN, NULL);
		if (0 != res)
		{
			UBP_MEDIA_SDK_ERROR("VideoChannelMS2::ConfigRecord:start recording  MS_DECODER_FILTER_SET_FRMAE_CALLBACK_FUN set error.res = " << res);
			return false;
		}
	}

	return true;
}



const int MAX_FILE_256M = 256 * 1024 * 1024;
int VideoChannelMS2::GetRecFileSize(int& size)
{
	if (size <= 0) {
		return MAX_FILE_256M;
	}

	return size;
}

const int VIDEODAIL = 1;
bool VideoChannelMS2::audioRecordStart(const int& sessionId)
{
	RtpRecvDataCallBackSession callbackInfo;

	callbackInfo.media_type = ENUM_AUDIO_AMR;
	callbackInfo.stream_id = 0;
	callbackInfo.session_id = sessionId;

	voice_channel_->VideoDailAudioRecordStart(&callbackInfo);

	return true;
}

bool ParseUserPath(std::string &savefile, std::string& savePath, std::string &basename)
{
	if (!savefile.empty()) {
		int lastPos = savefile.find_last_of("/\\", savefile.length());

		UBP_MEDIA_SDK_INFO("lastPos: " << lastPos << " " << savefile.length());
		UBP_MEDIA_SDK_INFO("savefile: " << savefile);

		if (lastPos > 0 && lastPos <= savefile.length()) {
			savePath = savefile.substr(0, lastPos);
			std::string name = savefile.substr(lastPos + 1, savefile.length());
			UBP_MEDIA_SDK_INFO("baseSavefile: " << name);
			if (!name.empty()) {
				basename = name;
				return true;
			}
		}
	}

	return false;
}

bool VideoChannelMS2::StartRecording(VoiceChannelMS2 *audioChannel, const int type, int maxSize)
{
	if (is_recording_) {
		UBP_MEDIA_SDK_WARN("have a recording task now.");
		return true;
	}

	wchar_t wCharDirBuf[512];
	bool appTime = true;
	std::string savepath = getRecordPath(std::to_string(userId));
	std::string baseSavefile(std::to_string(peerId));
	if (4 == type) {
		baseSavefile.append("_");
		baseSavefile.append(std::to_string(userId));
	}
	if (!StringUtil::IsTextUTF8(savepath.c_str(), savepath.length())) {
		memset(wCharDirBuf, 0, sizeof(wCharDirBuf));
		savepath = string_To_UTF8(savepath);
	}
	UBP_MEDIA_SDK_INFO("StartRecording: " << baseSavefile.c_str());
	RecFileSessionInfo info(savepath , baseSavefile.c_str(), GetRecFileSize(maxSize), videPalyload);

	rec_session_id_ = CreateRecord((RecFileSessionInfo*)&info);
	if (rec_session_id_ < 0) {
		UBP_MEDIA_SDK_ERROR("CreateRecord fail!");
		return false;
	}
	UBP_MEDIA_SDK_INFO("session_id: " << rec_session_id_);

	//注册回调
	RtpRecvDataCallBackSession callback_info;

	if (videPalyload == 104) {
		callback_info.media_type = ENUM_VIDEO_H265;
	}
	else {
		callback_info.media_type = ENUM_VIDEO_H264;
	}


	callback_info.stream_id = 1;
	callback_info.session_id = rec_session_id_;
	if (!ConfigRecord(true, &callback_info))
	{
		UBP_MEDIA_SDK_ERROR("VideoChannelMS2::StartRecording:viedo_channel_->ConfigRecord fail.");
		StopRecord(rec_session_id_);
		return false;
	}

	voice_channel_ = audioChannel;
	if (voice_channel_ != NULL)
	{
		audioRecordStart(rec_session_id_);
	}

	UBP_MEDIA_SDK_INFO("VideoChannelMS2::StartRecording:success.");

	is_recording_ = true;
	return is_recording_;
}

void VideoChannelMS2::StopRecording()
{
	if (!is_recording_) {
		UBP_MEDIA_SDK_DEBUG("is_recording_ is false!"); /* V1123.07(P3): benign no-op, downgrade from ERROR */
		return;
	}

	ConfigRecord(false, NULL);
	if (voice_channel_ != NULL) {
		voice_channel_->VideoDailAudioRecordStop();
	}

	StopRecord(rec_session_id_);

	UBP_MEDIA_SDK_INFO("VideoChannelMS2::StopRecording:success.rec_session_id_ = " << rec_session_id_);
	rec_session_id_ = -1;

	voice_channel_ = NULL;
	is_recording_ = false;

	return;
}

/*
  VideoStopCallback 函数,专门用来处理在电脑CPU很忙，视频服务器挂断、调度台为挂断出现黑屏现象。
  added by wangshiwei
*/
void VideoChannelMS2::VideoChannelStopCallback(void* session)
{
	try
    {
		if(session == NULL)
		{
			UBP_MEDIA_SDK_ERROR("VideoChannelStopCallback session is NULL");
		}

		VideoChannelMS2 *theChannel = reinterpret_cast<VideoChannelMS2 *>(session) ;
		if (theChannel == NULL)
		{
			UBP_MEDIA_SDK_ERROR("VideoChannelStopCallback theChannel is NULL.");
			return;
		}

		if (theChannel->stopCallback == NULL)
		{
			UBP_MEDIA_SDK_ERROR("VideoChannelStopCallback stopCallback is NULL.");
			return;
		}

		theChannel->stopCallback(theChannel->ridLogical_, theChannel->callbackId);

		VideoRenderer *theRender = theChannel->renderer_ ;
		VideoRenderer64 *theRender64 = theChannel->renderer64_ ;

        if(theRender == NULL && theRender64 == NULL)
			return;

		MSISDN64 resid;
		
		if(theRender != NULL)
		{
			resid = theRender->getLogical();
			theRender->RenderYUVFrameException(resid);
		}
		if(theRender64 != NULL)
		{
			resid = theRender64->getLogical();
			theRender64->RenderYUVFrameException(resid);
		}

    }
    catch(...)
    {
        UBP_MEDIA_SDK_FATAL("VideoChannelStopCallback exception.");
        return;
    }
}

//[TDTECH-jinglai.li-20151229]{
void VideoChannelMS2::VideoChannelRecvFirstDataCallback(void *session)
{
	try
    {
		if(session == NULL)
		{
			UBP_MEDIA_SDK_ERROR("VideoChannelRecvFirstDataCallback session is NULL");
		}

		VideoChannelMS2 *theChannel = reinterpret_cast<VideoChannelMS2 *>(session) ;
		if (theChannel == NULL)
		{
			return;
		}
		VideoRenderer *theRender = theChannel->renderer_ ;
		VideoRenderer64 *theRender64 = theChannel->renderer64_ ;

        if(theRender == NULL && theRender64 == NULL)
			return;

		MSISDN64 resid;
		
		if(theRender != NULL)
		{
			resid = theRender->getLogical();
			theRender->notifyRecvFirstVideoData(resid);
		}
		if(theRender64 != NULL)
		{
			resid = theRender64->getLogical();
			theRender64->notifyRecvFirstVideoData(resid);
		}
    }
    catch(...)
    {
        UBP_MEDIA_SDK_FATAL("VideoChannelRecvFirstDataCallback exception.");
        return;
    }
}

void VideoChannelMS2::TeardownVideo()
{
	active_ = false;	//add by wugang

    UBP_MEDIA_SDK_INFO("VideoChannelMS2::TeardownVideo ISDN=" << ridPhysical_);

	StopRecording();
	// add by caohui |->
	if (NULL != renderer_) {
		renderer_->stopRendering();//先停止绘制
	}
	if (NULL != renderer64_) {
		renderer64_->stopRendering();
	}
	// <-| add by caohui

	//DTS2016092100038 signal send probe packet to exit
	//Stop and join the NAT probe thread before releasing VideoStream/RtpSession.
	UBP_MEDIA_SDK_INFO("stopVideo_NAT_probe");
	stopVideo_NAT_probe(true);

    //注销RTP事件回调函数
    VideoStream *vs = GetVideoStream();
    if (vs)
    {
        UBP_MEDIA_SDK_INFO("stopVideoStream 1");
        rtp_session_signal_disconnect_by_callback(vs->session, NETWORK_ERROR_SIGNAL, VideoChannelRtpCallback);
        UBP_MEDIA_SDK_INFO("stopVideoStream 2");
        Deactive();

        // === 新增：先移除 KMC 模块，再停止流 ===
        if (m_kmcModule) {
            UnregisterKmcModule(vs->session);
        }

        UBP_MEDIA_SDK_INFO("stopVideoStream 3");
        emptyVideoQueue();
        UBP_MEDIA_SDK_INFO("stopVideoStream 4");
        video_stream_recv_only_stop_ex(vs);
        UBP_MEDIA_SDK_INFO("stopVideoStream 5");
        emptyVideoStream();
    }
	
	renderer_ = NULL;	// 再置空render
	renderer64_ = NULL;

	// 对独立资源在此处销毁其render； 对组合资源在stop_circledisplay时销毁
	if(mm != NULL && !mm->isMultiResource(this->ridLogical_))
	{
		mm->del_renderer(this->ridLogical_);
	}

	if(mm64 != NULL && !mm64->isMultiResource(this->ridLogical_))
	{
		mm64->del_renderer(this->ridLogical_);
	}


}

/*
    配置render， 未来也可以根据工作模式和呼叫类型来决定视频媒体RTP的方向

*/
void VideoChannelMS2::ConfigVideo(VideoStream *video, VideoStreamDir dir)
{
	MSISDN64 logicalID = this->ridLogical_;
	ConfigRender(logicalID, video);
}


/*
  int resID : renderID
*/
void VideoChannelMS2::ConfigRender(MSISDN64 logicalID, VideoStream * /*video*/)
{
    if(mm == NULL && mm64 == NULL)
    {
        UBP_MEDIA_SDK_WARN("No mediamanger is registered in VideoChannelMS2, skip ConfigRender");
        return;
    }

    if(mm != NULL)
	{
		if(mm->isMultiResource(logicalID))
		{	
			//对组合资源，直接从mediamanager中查找render
			renderer_ = mm->getRender4MultiResource(logicalID);
			if (renderer_ != NULL)
			{
				renderer_->SetResourceID(logicalID, this->ridPhysical_);
				UBP_MEDIA_SDK_INFO("a render for logical MultiResource " << logicalID << " is switched to  physical resource " << this->ridPhysical_);
			}
		}
		else
		{
			//对独立资源，调用工厂方法为该resource生成一个renderer， 并设置其resourceid
			renderer_ = mm->new_renderer((int)logicalID);
			if (renderer_ != NULL)
			{
				renderer_->SetResourceID(logicalID, this->ridPhysical_);
			}
		}
	}

	if(mm64 != NULL)
	{
		if(mm64->isMultiResource(logicalID))
		{	
			//对组合资源，直接从mediamanager中查找render
			renderer64_ = mm64->getRender4MultiResource(logicalID);
			if (renderer64_ != NULL)
			{
				renderer64_->SetResourceID(logicalID, this->ridPhysical_);
				UBP_MEDIA_SDK_INFO("a render for logical MultiResource " << logicalID << " is switched to  physical resource " << this->ridPhysical_);
			}
		}
		else
		{
			//对独立资源，调用工厂方法为该resource生成一个renderer， 并设置其resourceid
			renderer64_ = mm64->new_renderer(logicalID);
			if (renderer64_ != NULL)
			{
				renderer64_->SetResourceID(logicalID, this->ridPhysical_);
			}
		}	
	}
}

extern "C" 
{
    size_t b64_encode(void const *src, size_t srcSize, char *dest, size_t destLen);
}

void VideoChannelMS2::set_default_pps(VideoStream *video)
{
    //char sps[]= {0x67,0x42,0xc0,0x1e,0xe9,0x01,0x68,0x7b,0x20,0x00,0x00,0x00,0x01,0x68,0xce,0x06,0xe2};
    unsigned char sps[] = {0x67, 0x4d, 0x40, 0x28, 0x88, 0x8b, 0x50, 0x3c, 0x01, 0x13, 0xf2, 0xcd, 0x90, 0x00, 0x00, 0x70, 0x80, 0x00, 0x15, 0xf9, 0x00, 0x40, 0x00, 0x00};
    //char pps[]= {0x68,0xce,0x06,0xe2};
    unsigned char pps[] = {0x68, 0xee, 0x38, 0x80, 0x00, 0x00};
    int b64_size;

    char sps_out[100] = {0};
    char pps_out[100] = {0};

    b64_size = b64_encode((const char *)sps, sizeof(sps), NULL, 0);
    if(b64_size == 0)
    {
        ms_error("Failed to b64 encode key");
        return ;
    }

    sps_out[b64_size] = '\0';
    b64_encode((const char *)sps, sizeof(sps), sps_out, 100);

    b64_size = b64_encode((const char *)pps, sizeof(pps), NULL, 0);
    if(b64_size == 0)
    {
        ms_error("Failed to b64 encode key");
        return ;
    }

    pps_out[b64_size] = '\0';
    b64_encode((const char *)pps, sizeof(pps), pps_out, 100);

    char out_str[100] = {0};  //界面显示
    UBP_SAFE_SNPRINTF_S(out_str,sizeof(out_str)-1, "sprop-parameter-sets=%s,%s;", sps_out, pps_out);
    ms_message("Call decoder filter to set sprop-parameter-sets=%s,%s;", sps_out, pps_out);
    ms_filter_call_method(video->decoder, MS_FILTER_ADD_FMTP, (void *)out_str);
}

void VideoChannelMS2::X264_init(void)
{
    //ms2x264_init();
}

void VideoChannelMS2::emptyVideoStream()
{
    this->video_stream_ = 0;

    if(NULL != this->m_profile)
    {
        rtp_profile_destroy(this->m_profile);
        this->m_profile = NULL;
    }
}

void VideoChannelMS2::emptyVideoQueue()
{
    /*if(NULL != this->GetOrtpEvQueue())
    {
    rtp_session_unregister_event_queue(this->video_stream_->session, this->GetOrtpEvQueue());
    ortp_ev_queue_flush(this->GetOrtpEvQueue());
    ortp_ev_queue_destroy(this->GetOrtpEvQueue());
    }*/
}

void* VideoChannelMS2::sendprobePacket(void* instance)
{
	VideoChannelMS2 *videochannel = (VideoChannelMS2*)instance;
	if(videochannel == NULL)
	{
		UBP_MEDIA_SDK_INFO("video channel is NULL");
		return NULL;
	}

	int num = 0;
	bool bTimeoutFlag = false;
	int iSentNatPacketTotalTimes = lp_config_get_int(get_cfg(), "video", "sent_nat_packet_total_times", 0);
	int iSentNatPacketIntervalTime = lp_config_get_int(get_cfg(), "video", "sent_nat_packet_interval_time", 0);
	UBP_MEDIA_SDK_INFO("VideoChannelMS2::sendprobePacket enter");

	if (0 < iSentNatPacketTotalTimes) {
		videochannel->probePacketNum = iSentNatPacketTotalTimes;
	}
	if (0 < iSentNatPacketIntervalTime) {
		videochannel->gapTime = iSentNatPacketIntervalTime;
	}

	
	UBP_MEDIA_SDK_INFO("VideoChannelMS2::sendprobePacket get sent_nat_packet_total_times= " << videochannel->probePacketNum << ", sent_nat_packet_interval_time= " << videochannel->gapTime);
	UBP_MEDIA_SDK_INFO("VideoChannelMS2::sendprobePacket enter");
	while(num < videochannel->probePacketNum)
	{
		//Exit immediately once teardown starts to avoid using released VideoStream/RtpSession.
		if (!videochannel->active_)
		{
			UBP_MEDIA_SDK_INFO("VideoChannelMS2::sendprobePacket channel inactive, exit");
			break;
		}
		VideoStream *vs = videochannel->video_stream_;
		if (NULL == vs || NULL == vs->session)
		{
			UBP_MEDIA_SDK_INFO("VideoChannelMS2::sendprobePacket video stream invalid, exit");
			break;
		}
		RtpSession *session = vs->session;

		//create a probe packet
		mblk_t *packet = rtp_session_create_nat_probe_packet(session,videochannel->packetSSRC);
		if (NULL == packet)
		{
			UBP_MEDIA_SDK_INFO("VideoChannelMS2::sendprobePacket create probe packet failed, exit");
			break;
		}

		//send data without applying module
		int ret = rtp_session_data_send (session, packet);
		if (ret < 0)
		{
			//The socket is closed or the session is invalid, exit.
			UBP_MEDIA_SDK_INFO("VideoChannelMS2::sendprobePacket send failed, ret=" << ret << ", exit");
			break;
		}
		session->snd.ssrc = videochannel->packetSSRC;
		rtp_session_send_rtcp_nat_probe_packet(session);

		//condition wait
		if (0 == ::WaitForSingleObject(videochannel->natMutex, videochannel->gapTime))
		{
			UBP_MEDIA_SDK_INFO("VideoChannelMS2::sendprobePacket waken");
			break;
		}
		bTimeoutFlag = true;
		num++;
		UBP_MEDIA_SDK_DEBUG("VideoChannelMS2::sendprobePacket num=" << num); /* V1123.07(P3): per-packet INFO -> DEBUG */
	}
	//Thread handle and natMutex are reclaimed by stopVideo_NAT_probe(true).
	UBP_MEDIA_SDK_INFO("VideoChannelMS2::sendprobePacket exit, num=" << num);
	return NULL;
}

int VideoChannelMS2::sendVideo_probePacket(unsigned int SSRC,int send_probePacket_num,int gap_time)
{
	packetSSRC = SSRC;
	probePacketNum = send_probePacket_num;
	gapTime = gap_time;

    if (natProbeThread != NULL)
    {
        //Reclaim the handle if the previous probe thread has exited naturally; otherwise reject.
        if (WAIT_OBJECT_0 == ::WaitForSingleObject(natProbeThread, 0))
        {
            CloseHandle(natProbeThread);
            natProbeThread = NULL;
            if (natMutex != NULL)
            {
                CloseHandle(natMutex);
                natMutex = NULL;
            }
        }
        else
        {
            UBP_MEDIA_SDK_INFO("VideoChannelMS2::sendVideo_probePacket natProbeThread is not null");
            return -1;
        }
    }

	UBP_MEDIA_SDK_INFO("VideoChannelMS2::sendVideo_probePacket for NAT");
	natMutex = CreateEvent(NULL,FALSE, FALSE, NULL);
	if (natMutex == NULL)
	{
		UBP_MEDIA_SDK_FATAL("VideoChannelMS2::sendVideo_probePacket create natMutex failed");
		return -1;
	}
	if (0 != ms_thread_create(&natProbeThread, NULL, sendprobePacket, (void*)this))
	{
		UBP_MEDIA_SDK_FATAL("VideoChannelMS2::sendVideo_probePacket create probe thread failed");
		CloseHandle(natMutex);
		natMutex = NULL;
		natProbeThread = NULL;
		return -1;
	}
	return 0;
}

/* lijinglai add for rtprtx b */
void VideoChannelMS2::SetVideoRtpRtxParam(struct VideoStream_RtpRtx &param)
{
	if(video_stream_ != NULL && video_stream_->session != NULL)
	{
		rtp_session_set_rtprtx_enable(video_stream_->session,param.rtprtx_enable);
    	rtp_session_set_rtprtx_ssrc(video_stream_->session,param.rtprtx_ssrc);
		rtp_session_set_rtprtx_congestthd(video_stream_->session,param.congest_thd);
    	rtp_session_set_rtprtx_congest_timerthd(video_stream_->session,param.congest_timer_thd);
    	rtp_session_set_rtprtx_congestdelaythd(video_stream_->session,param.congestdelay_thd);
   	 	rtp_session_set_rtprtx_congestdelay_timerthd(video_stream_->session,param.congestdelay_timer_thd);
		rtp_session_set_sum_jitter_parmeter(video_stream_->session,param.sumjitter_param);
		rtp_session_set_rtprtx_max_trans_time(video_stream_->session,param.rtprtx_max_trans_time);
		rtp_session_set_rtprtx_max_check_time(video_stream_->session,param.rtprtx_max_check_time);

        rtp_session_set_cong_fb_info(video_stream_->session,param.congAck,param.congest_rr_interval, param.congest_rtp_lost_num);
    }
}
/* lijinglai add for rtprtx e */

void VideoChannelMS2::SetVideoMtu(int mtu)
{
	m_mtu = mtu;
}

int VideoChannelMS2::BuildVideo(int local_port,
								const char *remote_ip,
                                int remote_port,
								int payload,
								const char* fmtp,
                                int jitter,
								MSWebCam *cam,
								VideoStreamDir dir,
								mediaSrtpKey *srtpKey,
								int pattern_jitter,
								int videoType,
								const char *local_ip,
								int continous_p_frames,
								int min_drop_p_framenumber,
								int min_loss_rate,
								int encType,
								uint64_t kmcSessionId)
{
    PayloadType *pt = NULL;
    VideoStream *video = NULL;
    RtpSession *session = NULL;

	videPalyload = payload;
	_videoType = videoType;

	// ===== 加密模式分支处理（在创建 video stream 之前设置标志） =====
	m_useKmcEncryption = false;
	m_kmcSessionId = 0;
	m_kmcModule = nullptr;

	if (encType == ENCRYPTION_GETKEY_FROMKMC) {
		// === KMC 应用层加密模式 ===
		m_useKmcEncryption = true;
		m_kmcSessionId = kmcSessionId;
		UBP_MEDIA_SDK_INFO("BuildVideo: KMC encryption mode, sessionId=" << m_kmcSessionId);
	} else if (encType == ENCRYPTION_GETKEY_FROMLOCAL) {
		UBP_MEDIA_SDK_INFO("BuildVideo: SRTP encryption mode");
	} else {
		UBP_MEDIA_SDK_INFO("BuildVideo: no encryption");
	}

	UBP_MEDIA_SDK_INFO("VideoChannelMS2::BuildVideo payload=" << payload);

    m_profile = rtp_profile_clone_full(&av_profile);
	if (m_profile)
	{
		pt = rtp_profile_get_payload(m_profile, payload);
	}

    if(pt == NULL)
    {
        UBP_MEDIA_SDK_ERROR("get payload error!");
        return 1;
    }

    if(pt->type == PAYLOAD_VIDEO)
    {
        // 读取配置文件 MTU（仅当 API 未设置时生效，SetVideoMtu API 优先级 > 配置文件）
        if (m_mtu == 0) {
            int cfg_mtu = lp_config_get_int(get_cfg(), "video", "video_mtu", 0);
            if (cfg_mtu > 0) {
                m_mtu = cfg_mtu;
                UBP_MEDIA_SDK_INFO("video_mtu from config: " << cfg_mtu);
            }
        }

        // 应用 RTP MTU（ms_set_mtu 是 mediastreamer2 全局 API，须在 video_stream_new 之前调用）
        if (m_mtu > 0) {
            ms_set_mtu(m_mtu);
            UBP_MEDIA_SDK_INFO("SetVideoMtu applied: " << m_mtu);
        } else {
            UBP_MEDIA_SDK_INFO("SetVideoMtu skipped (using oRTP default 1500)");
        }

        //step 1：　创建一个VideoStream (not IPv6)
        if (local_ip == NULL)
        {
			UBP_MEDIA_SDK_INFO("VideoChannelMS2::BuildVideo ISDN=" << ridPhysical_ << ",port=" << local_port);
            video = video_stream_new(local_port, false);
        }
        else
        {
        	UBP_MEDIA_SDK_INFO("VideoChannelMS2::BuildVideo ISDN=" << ridPhysical_ << ",IP=" << local_ip << ",port=" << local_port);
            video = video_stream_new_with_ip(local_ip, local_port);
        }
      
        //step 2: 根据工作模式设置视频方向 (refactor to a function)
        ConfigVideo(video, dir);

		// KMC 加密模式下不设置 srtpKey（不使用 libsrtp 传输层加密）
		if(srtpKey && !m_useKmcEncryption)
		{
			UBP_MEDIA_SDK_INFO("srtpKey: "<<srtpKey->use_srtp);
			UBP_SAFE_MEMCPY_S(&video->srtpKey, srtpKey, sizeof(mediaSrtpKey));

			UBP_SAFE_MEMSET_S(&srtpKey->videoRecv, 0, sizeof(SalSrtpCryptoAlgo));
			UBP_SAFE_MEMSET_S(&srtpKey->videoSend, 0, sizeof(SalSrtpCryptoAlgo));
		}

        //step 3：　设置VideoStream的Render回调函数， 实现和APP层的交互
        //video_stream_set_render_callback(video, VideoChannelYuvRenderCallback, (void *)this);  /* modified by tanghailang */

        //step 4：　设置VideoStream的capture回调函数， 实现和APP层的交互
        //video_stream_set_reader_callback(thePlayer, VideoStreamReaderCallback);


        //step 5:   调用MediaStream2的API来创建videostream
	    /*
        int result = video_stream_start(
                                        video,           //VideoStream*
                                        m_profile,       //RtpProfile *profile,
                                        remote_ip,       //const char *remip,
                                        remote_port,     //int remport,
                                        remote_port + 1, //int rem_rtcp_port,
                                        payload,         //int payload,
                                        jitter,          //int jitt_comp,
                                        cam              //MSWebCam *device
                                       );
        */
		continous_p_frames = lp_config_get_int(get_cfg(), "dcconf", "video_continu_p_frames", 0);
		min_drop_p_framenumber = lp_config_get_int(get_cfg(), "dcconf", "video_min_drop_p_frame_number", 0);
		min_loss_rate = lp_config_get_int(get_cfg(), "dcconf", "video_min_loss_rate", 0);
		int hardwareDecodeDisable = lp_config_get_int(get_cfg(), "control", "hardware_decode_disable", 0);
		int isSavePreDecodeData = lp_config_get_int(get_cfg(), "video", "isSavePreDecodeData", 0);
		UBP_MEDIA_SDK_DEBUG("hardwareDecodeDisable: " << hardwareDecodeDisable);
		int result = 0;
		if(videoType == 1)
		{
			UBP_MEDIA_SDK_INFO("video_stream_start+++++++++++++++++++++++++++++++++\n");
			result = video_stream_start(video, m_profile, remote_ip,fmtp, remote_port, remote_port+1,payload, jitter, NULL, hardwareDecodeDisable);
		}else{
			UBP_MEDIA_SDK_INFO("video_stream_recv_only_start_ex+++++++++++++++++++++++++++++++++\n");
			result = video_stream_recv_only_start_ex(video, m_profile, remote_ip, remote_port, payload, jitter, hardwareDecodeDisable);
		}

        if(result == 0)
        {
			if (video)
			{
				session = video->session;
				this->video_stream_ = video;
			}
            if(this->renderer_ != NULL)
            {
                this->renderer_->SetVideoChannel((void *)this);
            }
			if(this->renderer64_ != NULL)
			{
				this->renderer64_->SetVideoChannel((void *)this);
			}
            SetVideoParams(pattern_jitter);
        }
        else
        {
            UBP_MEDIA_SDK_ERROR("start stream error!");
            return 1;
        }
		ms_filter_call_method(video->rtprecv, MS_RTPRECV_FILTER_SET_VIDEOSTOP_CALLBACK_FUN, VideoChannelStopCallback);//added by wangshiwei
		ms_filter_call_method(video->rtprecv, MS_RTPRECV_FILTER_SET_VIDEOSTOP_INFO, (void *)this);
		//[TDTECH-jinglai.li-20151229]{
		ms_filter_call_method(video->rtprecv, MS_RTPRECV_FILTER_SET_RECVFIRSTDATA_CB_FUN, VideoChannelRecvFirstDataCallback);
		ms_filter_call_method(video->rtprecv, MS_RTPRECV_FILTER_SET_RECVFIRSTDATA_INFO, (void *)this);
		//[TDTECH-jinglai.li-20151229]}
		ms_filter_call_method(video->decoder, MS_DECODER_FILTER_SET_RENDER_CALLBACK_FUN, VideoChannelYuvRenderCallback);
		ms_filter_call_method(video->decoder, MS_DECODER_FILTER_SET_RENDER_INFO, (void *)this);

		if(videoType == 1)
		{
			if(video->encoder){
				ms_filter_call_method(video->encoder, MS_DECODER_FILTER_SET_RENDER_CALLBACK_FUN, VideoChannelYuvRenderCallback);
				ms_filter_call_method(video->encoder, MS_DECODER_FILTER_SET_RENDER_INFO, (void *)this);
				ms_filter_call_method(video->encoder, MS_DECODER_FILTER_SET_SAVE_DECODEDATA, (void*)&isSavePreDecodeData);
			}
			if(video->local_decoder)
			{
				ms_filter_call_method(video->local_decoder, MS_DECODER_FILTER_SET_RENDER_CALLBACK_FUN, VideoChannelYuvRenderCallback);
				ms_filter_call_method(video->local_decoder, MS_DECODER_FILTER_SET_RENDER_INFO, (void *)this);
			}
		}

		
		/*added by lwx201687 begin*/
		ms_filter_call_method(video->decoder, MS_DECODER_FILTER_SET_CONTINU_P_FRAMES, (void *)&continous_p_frames);
		ms_filter_call_method(video->decoder, MS_DECODER_FILTER_SET_MIN_DROP_FRAME_NUM, (void *)&min_drop_p_framenumber);
		ms_filter_call_method(video->decoder, MS_RTPRECV_FILTER_SET_MIN_VIDEO_LOSSRATE, (void *)&min_loss_rate);
		/*added by lwx201687 end*/

		ms_filter_call_method(video->decoder, MS_DECODER_FILTER_SET_VIDEO_ISDN, (void *)&ridPhysical_);
		ms_filter_call_method(video->rtprecv, MS_RTPRECV_FILTER_SET_ISDN, (void *)&ridPhysical_);

		ms_filter_call_method(video->decoder, MS_DECODER_FILTER_SET_SPSPPS_CALLBACK_FUN, SpsPpsCallback);
		ms_filter_call_method(video->decoder, MS_DECODER_FILTER_SET_SAVE_DECODEDATA, (void*)&isSavePreDecodeData);
		ms_filter_call_method(video->decoder, MS_DECODER_FILTER_SET_SAVE_DECODEDATA_RELATIVE_PATH, (void*)"data");

		ms_filter_call_method(video->decoder, MS_DECODER_MEDIA_DATA_CALLBACK_FUN, mediaDataCallbakFuncPtr);
		
    }
    else
    {
        UBP_MEDIA_SDK_ERROR("codec select error!");
        return 1;
    }

    if(H264_PAYLOAD_TYPE == payload)
    {
        //set_default_pps(video);
    }

    //rtp_session_register_event_queue(session, m_queue);
	rtp_session_signal_connect(video_stream_->session,NETWORK_ERROR_SIGNAL, (RtpCallback)VideoChannelRtpCallback, (uintptr_t)this);

    active_ = true;

    // === KMC 加密模式下，注册 KMC 模块到 RtpSession ===
    if (m_useKmcEncryption && session && m_kmcSessionId > 0) {
        RegisterKmcModule(session);
    }

    UBP_MEDIA_SDK_INFO("BuildVideo successfully");

    return 0;
}

void VideoChannelMS2::SetVideoParams(int pattern_jitter)
{
	pattern_jitter = lp_config_get_int(get_cfg(), "video", "video_pattern_jitter", 1);
    int jitt_video_size  = lp_config_get_int(get_cfg(), "video", "v_jitt_buf_size", 2000);
    int jitt_video_min_size  = lp_config_get_int(get_cfg(), "video", "v_jitt_min_size", 200);
    int jitt_video_nom_size  = lp_config_get_int(get_cfg(), "video", "v_jitt_nom_size", 200);
	int jitt_video_smooth_size = lp_config_get_int(get_cfg(), "video", "v_jitt_smooth_nom_size", 800);
    int jitt_video_adaptive  = lp_config_get_int(get_cfg(), "video", "v_jitt_adaptive", 1);
	int jitt_video_shrink_percent =  lp_config_get_int(get_cfg(), "dcconf", "shrink_percent_jitter", 90);
	
    JBParameters jbp;
    /* configure jitter buffer with working default parameters */
    jbp.min_size = jitt_video_min_size;
    jbp.nom_size = jitt_video_nom_size;
    jbp.max_size = -1;
    jbp.max_packets = jitt_video_size; /* maximum number of packet allowed to be queued */
    jbp.adaptive = jitt_video_adaptive;
	jbp.shrink_percent = jitt_video_shrink_percent;
	if(1 == pattern_jitter){//0延时优生 1 流畅优先
		 jbp.nom_size = jitt_video_smooth_size;
	}
	ms_message("video jitt_video_nom_size: %d",  jbp.nom_size);
	ms_message("video jitt_pattern_jitter: %d",  pattern_jitter);
	ms_message("video jitt_shrink_percent: %d",  jbp.shrink_percent);
	ms_message("video max_packets: %d",  jbp.max_packets);

    rtp_session_set_jitter_buffer_params(this->video_stream_->session, &jbp);
}

int VideoChannelMS2::GetVideoType()
{
	return _videoType;
}
std::string VideoChannelMS2::GetVideoFmt()
{
	return mFmt;
}
int VideoChannelMS2::GetVideoLossrate()
{
    if(!active_)
    {
        UBP_MEDIA_SDK_ERROR("VideoChannelMS2::build video not ready.");
        return -1;
    }
	
	return rtp_session_get_lossrate(video_stream_->session);
}	
		
int VideoChannelMS2::GetVideoFramerate()
{
    if(!active_)
    {
        UBP_MEDIA_SDK_ERROR("VideoChannelMS2::build video not ready.");
        return -1;
    }
	
	return rtp_session_get_framerate(video_stream_->session);
}

float VideoChannelMS2::GetVideoBitrate()
{
    if(!active_)
    {
        UBP_MEDIA_SDK_ERROR("VideoChannelMS2::build video not ready.");
        return -1;
    }

    return rtp_session_compute_recv_bandwidth(video_stream_->session);
}

int VideoChannelMS2::GetVidePalyload()
{
	return videPalyload;
}

/*begin added by tanghailang*/
void VideoChannelMS2::InitAccompanyAudio(VoiceChannelMS2 *channel)
{
	if(channel)
	{
		ms_filter_call_method(video_stream_->rtprecv, 
			                  MS_RTP_RECV_INIT_ACCOMPANY_SESSION, 
							  channel->GetAudioStream()->session);
	}
}

void VideoChannelMS2::UnInitAccompanyAudio()
{
	ms_filter_call_method(video_stream_->rtprecv, 
		                  MS_RTP_RECV_UNINIT_ACCOMPANY_SESSION, 
						  NULL);
}
/*end added by tanghailang*/

/*
"network_error" : a network error happened on a socket. Arguments of the callback functions are
 						a const char * explaining the error, an int errno error code and the user_data as usual.
*/
void VideoChannelMS2::VideoChannelRtpCallback(struct _RtpSession *session, ...)
{
	//VideoChannelRtpCallback(struct _RtpSession *,uintptr_t arg1, uintptr_t arg2, ...)
	//table->callback[i](table->session,arg1,arg2,table->user_data[i]);
	//va_list args;
	//va_start (args, session);
	//ortp_logv(ORTP_ERROR, fmt, args);
	//va_end (args);

	//UBP_MEDIA_SDK_ERROR("############################RTP stream event#########");

	//VideoChannelErrorEventCallback()
}

void VideoChannelMS2::VideoChannelErrorEventCallback(void *user_pointer,int errorno, const char* errorinfo)
{
}

void VideoChannelMS2::SetUser(MSISDN64 userId, MSISDN64 peerId)
{
	this->peerId = peerId;
	this->userId = userId;
}

void VideoChannelMS2::GetUser(MSISDN64& userId, MSISDN64& peerId)
{
	peerId = this->peerId;
	userId = this->userId;
}

void VideoChannelMS2::SetSpsPpsCallback(SpsPpsCallbackFun callback)
{
	SpsPpsCallback = callback;
}

int VideoChannelMS2::SetWindowShareParam(std::string strWindowName) {
    if (video_stream_ == NULL) {
        UBP_MEDIA_SDK_ERROR("SetWindowShareParam fail, video stream is NULL");
        return -1;
    }

    if (video_stream_->pixconv == NULL) {
        UBP_MEDIA_SDK_DEBUG("SetWindowShareParam fail, pixconv is NULL"); /* V1123.07(P3): benign, downgrade from ERROR */
        return -1;
    }

    if (strWindowName.empty()) {
        ms_filter_call_method(video_stream_->pixconv, MS_FILTER_SET_WINDOW_NAME, NULL);
    } else {
        char cWindowName[1024] = {0};
        memcpy(cWindowName, strWindowName.c_str(), strWindowName.length());
        ms_filter_call_method(video_stream_->pixconv, MS_FILTER_SET_WINDOW_NAME, cWindowName);
    }
    return 0;
}

int VideoChannelMS2::SetVideoResizeMode(int mode) {
	UBP_MEDIA_SDK_INFO("Enter SetVideoResizeMode.");
	// 与 ScaleReinit/ScaleSetPara 等解码器重配置操作互斥，避免并发交错
	std::lock_guard<std::mutex> guard(m_scaleConfigMutex);
	if (video_stream_ == NULL) {
		UBP_MEDIA_SDK_ERROR("SetVideoResizeMode fail, video stream is NULL");
		return -1;
	}

	if (video_stream_->decoder == NULL) {
		UBP_MEDIA_SDK_ERROR("SetVideoResizeMode fail, decoder is NULL");
		return -1;
	}
	ms_filter_call_method(video_stream_->decoder, MS_DECODER_SET_VIDEO_RESIZE_MODE, &mode);
	UBP_MEDIA_SDK_INFO("leave SetVideoResizeMode.");
	return 0;
}

int VideoChannelMS2::VideoRorate(int direction) {
	UBP_MEDIA_SDK_INFO("Enter VideoRorate.");
	// 与 ScaleReinit/ScaleSetPara 等解码器重配置操作互斥，避免并发交错
	std::lock_guard<std::mutex> guard(m_scaleConfigMutex);
	if (video_stream_ == NULL) {
		UBP_MEDIA_SDK_ERROR("VideoRorate fail, video stream is NULL");
		return -1;
	}

	if (video_stream_->decoder == NULL) {
		UBP_MEDIA_SDK_ERROR("VideoRorate fail, decoder is NULL");
		return -1;
	}
	UBP_MEDIA_SDK_INFO("Enter ms_filter_call_method.");
	ms_filter_call_method(video_stream_->decoder, MS_DECODER_VIDEO_ROTATE, &direction);
	UBP_MEDIA_SDK_INFO("leave ms_filter_call_method.");
	return 0;
}

void VideoChannelMS2::setMediaDataCallbakFun(MediaDataCallbackFun funcPtr)
{
	UBP_MEDIA_SDK_DEBUG("Enter setVideoMediaDataCallbakFun.");
	mediaDataCallbakFuncPtr = funcPtr;
}

void VideoChannelMS2::setMediaDataSwitch(MediaDataParam dataParam, int direction)
{
	UBP_MEDIA_SDK_DEBUG("Enter setVideoMediaDataSwitch.");
	dataParam.isMediaDataPassthrough = lp_config_get_int(get_cfg(), "video", "isMediaDataPassthrough", 0);
	ms_filter_call_method(video_stream_->decoder, MS_DECODER_MEDIA_DATA_PARAM, (void *)&dataParam);
}

void VideoChannelMS2::SetVideoOpenFilter(int openFilter)
{
	this->openFilter = openFilter ? 1 : 0;
}
int VideoChannelMS2::GetVideoOpenFilter() const
{
	return this->openFilter;
}

bool VideoChannelMS2::SwitchWindow()
{
	// 持锁翻转状态并重配置，避免与其他线程的 ScaleReinit/ScaleSetPara 并发交错
	std::lock_guard<std::mutex> guard(m_scaleConfigMutex);
	// 翻转画面切换状态，并返回最新的状态值
	m_bSwitchWindow = !m_bSwitchWindow;
	UBP_MEDIA_SDK_INFO("VideoChannelMS2::SwitchWindow ridLogical=" << ridLogical_ << ", ridPhysical=" << ridPhysical_
		<< ", switch to " << (m_bSwitchWindow ? "swapped(local as main)" : "normal(remote as main)")
		<< ", winSize=" << m_WinWidth << ":" << m_WinHeight);
	char bWinSizeStr[64] = "";
	sprintf(bWinSizeStr, "%d:%d", m_WinWidth, m_WinHeight);
	ScaleReinitImpl(bWinSizeStr, m_bSwitchWindow);
	return m_bSwitchWindow;
}

void VideoChannelMS2::ScaleReinit(char* args, bool bSwitchWindow /* 是否切换窗口播放 */)
{
	// 渲染线程/推流线程/服务线程均可能并发调用，串行化对过滤器（无内部锁）的重配置
	std::lock_guard<std::mutex> guard(m_scaleConfigMutex);
	ScaleReinitImpl(args, bSwitchWindow);
}

void VideoChannelMS2::ScaleReinitImpl(char* args, bool bSwitchWindow /* 是否切换窗口播放 */)
{
	int b_WinWidth = 0, b_WinHeight = 0; // 播放远端画面窗口大小
	int l_WinWidth = 0, l_WinHeight = 0; // 播放本端画面窗口大小
	int tmpW = 0;
	char bWinSizeStr[64] = "";
	char lWinSizeStr[64] = "";

	// 从字符串中解析出宽度和高度
	if (sscanf((char*)args, "%d:%d", &b_WinWidth, &b_WinHeight) != 2) {
		UBP_MEDIA_SDK_INFO("dec_scale_setscale failed, args = " << args);
		return;
	}

	// 视频流可能已销毁（Teardown 并发），避免空指针访问
	if (!video_stream_ || !video_stream_->decoder) {
		UBP_MEDIA_SDK_INFO("ScaleReinit skip, video_stream_ invalid, args = " << args);
		return;
	}

	l_WinWidth = b_WinWidth / 4 + 4 - (b_WinWidth / 4) % 4;
	l_WinHeight = b_WinHeight / 4 + 4 - (b_WinHeight / 4) % 4;
	tmpW = (int)((float)b_WinWidth / (float)b_WinHeight * (float)l_WinHeight);
	if (l_WinWidth > tmpW) {
		l_WinWidth = tmpW + 4 - tmpW % 4;
	} else {
		l_WinHeight = (int)((float)l_WinWidth * (float)b_WinHeight / (float)b_WinWidth);
		l_WinHeight += 4 - l_WinHeight % 4;
	}

	sprintf(bWinSizeStr, "%d:%d", b_WinWidth, b_WinHeight);
	sprintf(lWinSizeStr, "%d:%d", l_WinWidth, l_WinHeight);
	UBP_MEDIA_SDK_INFO("VideoChannelMS2::ScaleReinit ridLogical=" << ridLogical_ << ", args=" << args
		<< ", bSwitchWindow=" << (bSwitchWindow ? "true" : "false")
		<< ", mainSize=" << bWinSizeStr << ", localSize=" << lWinSizeStr);

	// 窗口尺寸跟踪需在两种画面布局下都更新，避免切换后最大化时用旧尺寸重建解码器
	m_WinWidth = b_WinWidth;
	m_WinHeight = b_WinHeight;
	if (!bSwitchWindow) {
		ms_filter_call_method(video_stream_->decoder, MS_SCALEFILTER_REINIT, bWinSizeStr);
		if (video_stream_->encoder) {
			ms_filter_call_method(video_stream_->encoder, MS_FILTER_SETSCALE, lWinSizeStr);
		}
	} else {
		ms_filter_call_method(video_stream_->decoder, MS_SCALEFILTER_REINIT, lWinSizeStr);
		if (video_stream_->encoder) {
			ms_filter_call_method(video_stream_->encoder, MS_FILTER_SETSCALE, bWinSizeStr);
		}
	}
}

void VideoChannelMS2::ScaleSetPara(char* args, bool bSwitchWindow /* 是否切换窗口播放 */)
{
	// 渲染线程/推流线程/服务线程均可能并发调用，串行化对过滤器（无内部锁）的重配置
	std::lock_guard<std::mutex> guard(m_scaleConfigMutex);
	ScaleSetParaImpl(args, bSwitchWindow);
}

void VideoChannelMS2::ScaleSetParaImpl(char* args, bool bSwitchWindow /* 是否切换窗口播放 */)
{
	int b_WinWidth = 0, b_WinHeight = 0; // 播放远端画面窗口大小
	int l_WinWidth = 0, l_WinHeight = 0; // 播放本端画面窗口大小
	int tmpW = 0;
	char bWinSizeStr[64] = "";
	char lWinSizeStr[64] = "";

	// 从字符串中解析出宽度和高度
	if (sscanf((char*)args, "%d:%d", &b_WinWidth, &b_WinHeight) != 2) {
		UBP_MEDIA_SDK_INFO("dec_scale_setpara failed, args = " << args);
		return;
	}

	// 视频流可能已销毁（Teardown 并发），避免空指针访问
	if (!video_stream_ || !video_stream_->decoder) {
		UBP_MEDIA_SDK_INFO("ScaleSetPara skip, video_stream_ invalid, args = " << args);
		return;
	}

	l_WinWidth = b_WinWidth / 4 + 4 - (b_WinWidth / 4) % 4;
	l_WinHeight = b_WinHeight / 4 + 4 - (b_WinHeight / 4) % 4;
	tmpW = (int)((float)b_WinWidth / (float)b_WinHeight * (float)l_WinHeight);
	if (l_WinWidth > tmpW) {
		l_WinWidth = tmpW + 4 - tmpW % 4;
	} else {
		l_WinHeight = (int)((float)l_WinWidth * (float)b_WinHeight / (float)b_WinWidth);
		l_WinHeight += 4 - l_WinHeight % 4;
	}

	sprintf(bWinSizeStr, "%d:%d", b_WinWidth, b_WinHeight);
	sprintf(lWinSizeStr, "%d:%d", l_WinWidth, l_WinHeight);
	UBP_MEDIA_SDK_INFO("VideoChannelMS2::ScaleSetPara ridLogical=" << ridLogical_ << ", args=" << args
		<< ", bSwitchWindow=" << (bSwitchWindow ? "true" : "false")
		<< ", mainSize=" << bWinSizeStr << ", localSize=" << lWinSizeStr);

	// 窗口尺寸跟踪需在两种画面布局下都更新，避免切换后最大化时用旧尺寸重建解码器
	m_WinWidth = b_WinWidth;
	m_WinHeight = b_WinHeight;
	if (!bSwitchWindow) {
		ms_filter_call_method(video_stream_->decoder, MS_SCALEFILTER_SETPARA, bWinSizeStr);
		if (video_stream_->encoder) {
			ms_filter_call_method(video_stream_->encoder, MS_FILTER_SETSCALE, lWinSizeStr);
		}
	} else {
		ms_filter_call_method(video_stream_->decoder, MS_SCALEFILTER_SETPARA, lWinSizeStr);
		if (video_stream_->encoder) {
			ms_filter_call_method(video_stream_->encoder, MS_FILTER_SETSCALE, bWinSizeStr);
		}
	}
}

// ============================================================================
// KMC 加密模块注册/移除/设置方法（新增）
// ============================================================================

void VideoChannelMS2::RegisterKmcModule(RtpSession *session)
{
    if (!session) {
        UBP_MEDIA_SDK_ERROR("RegisterKmcModule(Video): session is null, skip");
        return;
    }
    if (m_kmcSessionId == 0) {
        UBP_MEDIA_SDK_WARN("RegisterKmcModule(Video): kmcSessionId is 0, skip (will retry on setKmcSessionId)");
        return;
    }
    if (m_kmcModule) {
        UBP_MEDIA_SDK_WARN("RegisterKmcModule(Video): KMC module already registered");
        return;  // 防止重复注册
    }

    m_kmcModule = new KmcRtpModule(m_kmcSessionId, /*isAudio=*/false, "Video");
    RtpModule *mod = m_kmcModule->GetOrtpModule();
    if (!mod) {
        UBP_MEDIA_SDK_ERROR("RegisterKmcModule(Video): ortp_malloc failed, module allocation error");
        delete m_kmcModule;
        m_kmcModule = nullptr;
        return;
    }
    rtp_session_add_module(session, mod);

    UBP_MEDIA_SDK_INFO("KMC RtpModule registered on video session, sessionId=" << m_kmcSessionId);
}

void VideoChannelMS2::UnregisterKmcModule(RtpSession *session)
{
    if (!m_kmcModule || !session) return;

    rtp_session_remove_module(session, "KMC_Encryption");
    // OnDestroy 仅清除 mod->data 指针，不 delete this
    delete m_kmcModule;     // 持有者负责释放
    m_kmcModule = nullptr;

    UBP_MEDIA_SDK_INFO("KMC RtpModule unregistered from video session");
}

void VideoChannelMS2::setKmcSessionId(uint64_t sessionId)
{
    m_kmcSessionId = sessionId;
    UBP_MEDIA_SDK_INFO("VideoChannelMS2::setKmcSessionId: " << sessionId);

    if (m_useKmcEncryption && !m_kmcModule && video_stream_ && sessionId > 0) {
        RegisterKmcModule(video_stream_->session);
    }
}
