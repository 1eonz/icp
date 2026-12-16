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

#include <ortp/b64.h>
#include "media_util.h"
#include "mediastreamer2/msrtp.h"

/*modified by tanghailang */
//#include "mediastreamer2/msextdisplay.h"


//#include "servicecontextloader.h"
#include "voicechannel_ms2.h"

/*video payload type*/
#define H264_PAYLOAD_TYPE 102
#include "media_common.h"
#include <stdarg.h>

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

            theChannel->stopVideo_NAT_probe();			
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

void VideoChannelMS2::stopVideo_NAT_probe()
{
	if (natProbeThread != NULL)
	{
		SetEvent(natMutex);
		WaitForSingleObject(natProbeThread, INFINITE);
	}	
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
	
	//DTS2016092100038 signal send probe packet to exit
    stopVideo_NAT_probe();

	UBP_MEDIA_SDK_INFO("VideoChannelMS2::TeardownVideo ISDN=" << ridPhysical_);

	if(renderer_ == NULL && renderer64_ == NULL)
	{
		UBP_MEDIA_SDK_WARN("VideoChannelMS2::TeardownVideo renderer is NULL");
		return;
	}
	
	renderer_   = NULL;	// 先将render置空， 阻止绘制回调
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

	UBP_MEDIA_SDK_INFO("VideoChannelMS2::sendprobePacket enter");

	if(videochannel == NULL)
	{
		UBP_MEDIA_SDK_INFO("video channel is NULL");
		return NULL;
	}

	RtpSession *session = videochannel->video_stream_->session;
	int num = 0;
	while(num < videochannel->probePacketNum)
	{
		//create a probe packet
		mblk_t *packet = rtp_session_create_nat_probe_packet(session,videochannel->packetSSRC);

		//send data without applying module
		int ret = rtp_session_data_send (session, packet);
		session->snd.ssrc = videochannel->packetSSRC;
		rtp_session_send_rtcp_nat_probe_packet(session);

		//condition wait
		if (0 == ::WaitForSingleObject(videochannel->natMutex, videochannel->gapTime))
		{
			UBP_MEDIA_SDK_INFO("VideoChannelMS2:send_probePacket waken");
			break;
		}
		num++;
		UBP_MEDIA_SDK_INFO("VideoChannelMS2:send_probePacket num=" << num);
	}
	videochannel->natProbeThread = NULL;
	CloseHandle(videochannel->natMutex);
	videochannel->natMutex = NULL;
	return NULL;
}

int VideoChannelMS2::sendVideo_probePacket(unsigned int SSRC,int send_probePacket_num,int gap_time)
{
	if (natMutex != NULL)
	{
		return -1;
	}

	packetSSRC = SSRC;
	probePacketNum = send_probePacket_num;
	gapTime = gap_time;

	UBP_MEDIA_SDK_INFO("sendVideo_probePacket::send_probePacket for NAT");
	natMutex = CreateEvent(NULL,FALSE, FALSE, NULL);
	ms_thread_create(&natProbeThread, NULL, sendprobePacket, (void*)this);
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
								int min_loss_rate)
{
    PayloadType *pt = NULL;
    VideoStream *video = NULL;
    RtpSession *session = NULL;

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

		if(srtpKey)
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

		int result = 0;
		if(videoType == 1)
		{
			UBP_MEDIA_SDK_INFO("video_stream_start+++++++++++++++++++++++++++++++++\n");
			result = video_stream_start(video, m_profile, remote_ip,fmtp, remote_port, remote_port+1,payload, jitter, NULL);
		}else{
			UBP_MEDIA_SDK_INFO("video_stream_recv_only_start_ex+++++++++++++++++++++++++++++++++\n");
			result = video_stream_recv_only_start_ex(video, m_profile, remote_ip, remote_port, payload, jitter);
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
    UBP_MEDIA_SDK_INFO("BuildVideo successfully");
    return 0;
}

void VideoChannelMS2::SetVideoParams(int pattern_jitter)
{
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



//using namespace ubp::platform::timer;
VideoStream_Stopper::VideoStream_Stopper()
{

}

void  VideoStream_Stopper::stopVideoStream(VideoChannelMS2 *channel)
{
    if(channel != NULL)
    {
    	UBP_MEDIA_SDK_INFO("VideoStream_Stopper::stopVideoStream B");
		//注销RTP事件回调函数
		rtp_session_signal_disconnect_by_callback(channel->GetVideoStream()->session,NETWORK_ERROR_SIGNAL, VideoChannelMS2::VideoChannelRtpCallback);

		UBP_MEDIA_SDK_INFO("VideoStream_Stopper::stopVideoStream 1");
        VideoStream *vs = channel->GetVideoStream();
        if(vs)
        {
        	UBP_MEDIA_SDK_INFO("VideoStream_Stopper::stopVideoStream 2");
            channel->Deactive();
			UBP_MEDIA_SDK_INFO("VideoStream_Stopper::stopVideoStream 3");
            channel->emptyVideoQueue();
			UBP_MEDIA_SDK_INFO("VideoStream_Stopper::stopVideoStream 4");
            //video_stream_stop(vs);
			/*modified by tanghailang*/
			video_stream_recv_only_stop_ex(vs);
			UBP_MEDIA_SDK_INFO("VideoStream_Stopper::stopVideoStream 5");
            channel->emptyVideoStream();
			UBP_MEDIA_SDK_INFO("VideoStream_Stopper::stopVideoStream success");
        }
        else
        {
        	UBP_MEDIA_SDK_INFO("VideoStream_Stopper::stopVideoStream Error");
            UBP_MEDIA_SDK_ERROR("############################VS EMPTY#########");
        }
		UBP_MEDIA_SDK_INFO("VideoStream_Stopper::stopVideoStream E");
        //delete channel; //Fix memory leak; 按照wangkai要求，此处不析构，上层自己处理2013-06-17
    }
}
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