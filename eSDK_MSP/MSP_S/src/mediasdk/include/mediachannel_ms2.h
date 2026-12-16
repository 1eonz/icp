/********************************************************************
Copyright 2012,TD-Tech. Co., Ltd.
Filename:    mediachannel_ms2.h
Author:      Wang Kai
Created:     2012/09/12 14:50
Description:  基于MediaStream2(in Linphone)的 VoiceChannel 和 VideoChannel 实现类
              主要借助于 MediaStream2中的audiostream 和 videostream 结构及相应的函数来实现
               并通过MediaManager 接口提供的VideoRenderer 和 VideoCapturer 来和GUI层交互
*********************************************************************/

#ifndef MEDIACHANNEL_MS2_H
#define MEDIACHANNEL_MS2_H

#include "mediastreamer2/mediastream.h"
#include "media_export.h"

#include <mutex>

class MediaManager;
class MediaManager64;
class VideoRenderer;
class VideoRenderer64;
class VoiceChannelMS2;
class KmcRtpModule;  // 前向声明

class VideoChannelMS2
        //      : public VideoMediaChannel
{
public:
	typedef void(*VideoStopCallback)(int, int);
public:     //抽象接口定义
    static VideoChannelMS2* new_VideoChannel(MSISDN64 ridLogical,MSISDN64 ridPhysical);
    virtual ~VideoChannelMS2();

    void SetVideoRender(VideoRenderer* render);
	void SetVideoRender64(VideoRenderer64* render);
    void SetMediaManager(MediaManager* mm_);
	void SetMediaManager64(MediaManager64* mm_);
    VideoRenderer64* GetVideoRender64();

	int BuildVideo(int local_port, const char *remote_ip,
                   int remote_port, int payload, const char *fmtp,
                   int jitter, MSWebCam* cam,VideoStreamDir dir,mediaSrtpKey *srtpKey = NULL,int pattern_jitter = 0,int videoType = 0,
				   const char * local_ip = NULL,int continous_p_frames = 0,int min_drop_p_framenumber = 0,int min_loss_rate = 5,
				   int encType = 0, uint64_t kmcSessionId = 0);

    VideoStream* GetVideoStream(){return video_stream_; }
    RtpProfile* GetRtpProfile(){return m_profile; }

    void TeardownVideo();
    /* lijinglai add for rtprtx b */
	void SetVideoRtpRtxParam(struct VideoStream_RtpRtx &param);
	/* lijinglai add for rtprtx e */

	// 设置 RTP MTU（字节）。mtu <= 0：不设置，使用 oRTP 默认 1500；mtu > 0：在 BuildVideo 中 video_stream_new 之前调用 ms_set_mtu 生效
	void SetVideoMtu(int mtu);

    static void X264_init(void);

    void emptyVideoStream();
    void emptyVideoQueue();

    void Deactive()
    {
        active_ = false;
    }
	void SetVideoFmt(std::string fmt)
	{
		mFmt = fmt;
	}
	std::string GetVideoFmt();
    int GetVideoLossrate();
    int GetVideoFramerate();
    float GetVideoBitrate();
    int GetVidePalyload();

    void InitAccompanyAudio(VoiceChannelMS2 *channel);    /*added by tanghailang*/
    void UnInitAccompanyAudio();                          /*added by tanghailang*/

    static void VideoChannelRtpCallback(struct _RtpSession *, ...);

    //video NAT穿越场景发送首包
    int sendVideo_probePacket(unsigned int SSRC , int send_probePacket_num,int gap_time);
    //to stop_NAT_probe ---added by wangshiwei
    //wait_thread为true时等待探针线程真正退出并回收句柄
    void stopVideo_NAT_probe(bool wait_thread = false);

	//[TDTECH-jinglai.li-20151202]{
    // add for encryption
    void setEncrypTionType(int encrypType);
    void setEncrypTionKeyIndex(int encrypIndex);
    void enableEncryption();
    void disableEncryption();
    //[TDTECH-jinglai.li-20151202]{
	void registerErrorCallback(VideoStopCallback, int bid);

	bool StartRecording(VoiceChannelMS2 *companyVoice, const int type, int maxSize = 0);
	bool ConfigRecord(bool is_start, RtpRecvDataCallBackSession *session_info);
	void StopRecording();
	bool audioRecordStart(const int& sessionId);

	void SetUser(MSISDN64 userId, MSISDN64 peerId);
    void GetUser(MSISDN64 &userId, MSISDN64 &peerId);
    int GetVideoType();
    void SetSpsPpsCallback(SpsPpsCallbackFun);
    int SetWindowShareParam(std::string strWindowName);
	int VideoRorate(int direction);
	int SetVideoResizeMode(int mode);
	void ScaleReinit(char* args, bool bSwitchWindow = false);
    void ScaleSetPara(char* args, bool bSwitchWindow = false);
    void setMediaDataCallbakFun(MediaDataCallbackFun funcPtr);
    void setMediaDataSwitch(MediaDataParam dataParam, int direction=0);

    void SetVideoOpenFilter(int openFilter);
    int GetVideoOpenFilter() const;
    bool SwitchWindow(); // 翻转画面切换状态，返回最新的状态值
    bool IsSwitchWindow() const { return m_bSwitchWindow; } // 获取画面切换状态
private:       //基于MediaStream2的实现定义
    MSISDN64 ridPhysical_;             //本channel对应的捕获输入时的resourceID
    MSISDN64 ridLogical_;              //本channel对应的绘制输出时的resourceID

	MSISDN64 peerId;
	MSISDN64 userId;

	//[TDTECH-jinglai.li-20151202]{
    // add for encryption
    int mEncryptionType;
    int mEncryptionIndex;
    int mEnableEncryption;
   //[TDTECH-jinglai.li-20151202]{

	// === KMC 加密相关（新增） ===
	uint64_t      m_kmcSessionId = 0;       // KMC 加解密会话 ID
	bool          m_useKmcEncryption = false;   // 是否启用 KMC 应用层加密
	KmcRtpModule *m_kmcModule = nullptr;          // KMC RTP 加解密模块实例（持有者管理生命周期）

	// KMC 模块注册/移除（新增方法）
	void RegisterKmcModule(RtpSession *session);
	void UnregisterKmcModule(RtpSession *session);
	void setKmcSessionId(uint64_t sessionId);

	VideoStopCallback stopCallback;
    SpsPpsCallbackFun SpsPpsCallback;
	int callbackId;
    bool is_recording_; //标志当前是否已经启动录音
    VoiceChannelMS2* voice_channel_; //伴音的Channel，录像时有用
    int rec_session_id_;
	std::string mFmt;//0->CIF,1->QCIF,2->D1,3->720P,4->1080P,5->2K,6->4K
    //added in TTR4.0
	ms_thread_t natProbeThread; 
	HANDLE natMutex;

	unsigned int packetSSRC;
	int probePacketNum;
	int gapTime;
	static void* sendprobePacket(void* instance);
    
    int	_videoType;
	int videPalyload;

    int openFilter; // 滤镜开关

    int mediaDataSwitch;
    MediaDataCallbackFun mediaDataCallbakFuncPtr;
    int m_mtu = 0; // RTP MTU：0=未配置（使用 oRTP 默认 1500），>0=待应用值（SetVideoMtu API 优先级高于配置文件）
    int m_WinWidth; // 播放远端画面窗口宽度
    int m_WinHeight; // 播放远端画面窗口高度
    bool m_bSwitchWindow = false; // 画面切换状态：true-已切换（本地为主画面）；false-未切换（远端为主画面）

    void ScaleReinitImpl(char* args, bool bSwitchWindow);  // ScaleReinit 无锁实现，调用方须持有 m_scaleConfigMutex
    void ScaleSetParaImpl(char* args, bool bSwitchWindow); // ScaleSetPara 无锁实现，调用方须持有 m_scaleConfigMutex
    mutable std::mutex m_scaleConfigMutex; // 缩放重配置串行锁：渲染/推流/服务多线程并发调用 ScaleReinit/ScaleSetPara 时，防止对 decoder/encoder 过滤器并发重配置导致内部状态损坏
protected:
    VideoRenderer *renderer_;
	VideoRenderer64 *renderer64_;
    VideoStream* video_stream_;     //视频通道
    MediaManager* mm;
	MediaManager64* mm64;
    RtpProfile * m_profile;
    //OrtpEvQueue * m_queue;   rmv m_queue mod by wugang,wangkai
    bool active_;
    VideoChannelMS2(MSISDN64 ridLogical,MSISDN64 ridPhysical);

    void ConfigVideo(VideoStream* video,VideoStreamDir dir);
    void ConfigRender(MSISDN64 renderID,VideoStream * video);
    void SetVideoParams(int pattern_jitter);
    static void VideoChannelRenderCallback(void *user_pointer, const MSPicture *local_view, const MSPicture *remote_view);
    static void VideoChannelYuvRenderCallback(void *user_pointer, const MSPicture *local_view, const MSPicture *remote_view, const void *time_stat);
	static void VideoChannelStopCallback(void *session);//added by wangshiwei

	//[TDTECH-jinglai.li-20150314]{
	static void VideoChannelFileFullCallBack(void *user_pointer,const void *filename);
	//[TDTECH-jinglai.li-20150314]}
	//[TDTECH-jinglai.li-20151229]{
	static void VideoChannelRecvFirstDataCallback(void *session);
	//[TDTECH-jinglai.li-20151229]}
	
    static void set_default_pps(VideoStream * video);

    static void VideoChannelErrorEventCallback(void *user_pointer,int errorno, const char* errorinfo);

	int GetRecFileSize(int& size);
    
};


/* lijinglai add for rtprtx b */
struct VideoStream_RtpRtx
{
	int rtprtx_enable;
	int sumjitter_param;
    int congAck;
	uint32_t congest_thd;
  	uint32_t congestdelay_thd;
  	uint32_t congest_timer_thd;
  	uint32_t congestdelay_timer_thd;
  	uint32_t  rtprtx_ssrc;
	uint32_t  rtprtx_max_trans_time;
	uint32_t  rtprtx_max_check_time;

    uint32_t  congest_rr_interval;
    uint32_t  congest_rtp_lost_num;
};
/* lijinglai add for rtprtx e */
#endif // MEDIACHANNEL_MS2_H
