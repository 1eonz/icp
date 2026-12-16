/********************************************************************
Copyright 2012,TD-Tech. Co., Ltd.
Filename:    mediachannel_ms2.h
Author:      Wang Kai
Created:     2012/09/12 14:50
Description:  基于MediaStream2(in Linphone)的 VoiceChannel 和 VideoChannel 实现类
              主要借助于 MediaStream2中的audiostream 和 videostream 结构及相应的函数来实现
               并通过MediaManager 接口提供的VideoRenderer 和 VideoCapturer 来和GUI层交互
*********************************************************************/

#ifndef VOICECHANNEL_MS2_H
#define VOICECHANNEL_MS2_H

#pragma warning(disable: 4251)


#include <string>
#include "media_export.h"
#include "common/semaphore.h"
#include "mediastreamer2/mediastream.h"

/*added by tanghailang*/
class SoundCardManager
{
public:
	SoundCardManager();
	~SoundCardManager();

	void ReloadCardManager();

	void ReloadPlaybackManager();
	void ReloadCaptureManager();

	MSSndCard* GetDefaultCaptureCard();
	
	MSSndCard* GetPlaybackCard(const char* speaker_id = NULL);
    MSSndCard* GetCaptureCard(const char* mic_id = NULL);

	MSSndCardManager& GetPlaybackMSSndCardManager() {return playbackManager;}
	MSSndCardManager& GetCaptureMSSndCardManager() {return captureManager;}

private:
	MSSndCardManager playbackManager;
	MSSndCardManager captureManager;
};



class VoiceChannelMS2
      	  
{
public:
	typedef void(*AudioStopCallback)(int,int);
 public:        //抽象接口定义
  VoiceChannelMS2(MSISDN64 rid_);
  virtual ~VoiceChannelMS2();

  //关闭或打开喇叭（speaker）
  void SetPlayout(bool playout);

  //关闭或打开麦克风（MIC）
  virtual bool SetSend(bool send);
  
  //Audio channel buildup and teardown
  
  //[TDTECH-jinglai.li-20151208]{
  //add "speaker_id" for select output devices
  //enctype为加密的业务类型，默认为0，1为点呼，2为组呼，index为通过cmmsg获得的加解密index
  int BuildAudio(int local_port, const char *remote_ip,
                             int remote_port, int payload, const char *fmtp,
                             int jitter, bool ec, int bitrate, mediaSrtpKey *srtpKey = NULL, int pattern_jitter = 1, const char *local_ip=NULL,
                             const char* speaker_id=NULL,const char* mic_id=NULL, bool isEncryptAudio = false, int encType = 0, int index = -1);

  // 把文件里的声音数据发到对端
  int BuildAudoBroadcast(int local_port, const char *remote_ip, int remote_port, int payload,
	  const char *fmtp, const char* audioFile, mediaSrtpKey *srtpKey = NULL,
	  const char *local_ip = NULL);
  void CancelAudoBroadcast();

  //[TDTECH-jinglai.li-20151208]{
  void TeardownAudio();

  //[TDTECH-jinglai.li-20151208]}
  //local ring start and stop
  virtual void StartRing(bool bIncomingCall);
  virtual void StopRing();

  //麦克风并发控制
  void AttachMIC();
  void DetachMIC();

  AudioStream* GetAudioStream(){return audio_stream_;}
  void SetPlaybackGainDB(float gaindb);
  float GetPlaybackGainDB();

  //void fill_stats(DcCallLog *log);

  // added in TTR4.0
  //to stop_NAT_probe ---added by wangshiwei
  void stopAudio_NAT_probe();
  //audio NAT穿越场景发送首包
  int sendAudio_probePacket(unsigned int SSRC,int send_probepacket_num,int gap_time);

  //[TDTECH-jinglai.li-20151202]{
  // add for encryption
  void setEncrypTionType(int encrypType);
  void setEncrypTionKeyIndex(int encrypIndex);
  void enableEncryption();
  void disableEncryption();
  //[TDTECH-jinglai.li-20151202]{

  void audioCallHold();
  void audioCallUnhold();
  void setForeverSendNat(bool value);
 
  void closeRtpCheck();
  void registerErrorCallback(AudioStopCallback, int);
  void SetUser(MSISDN64 userId, MSISDN64 peerId);

  bool IsBroadcast() { return isBroadcast; }

  void setMediaDataCallbakFun(MediaDataCallbackFun funcPtr);
  void setMediaDataSwitch(MediaDataParam dataParam);

 private:       //基于MediaStream2的实现定义

  MSISDN64 rid;  //resource ID

  MSISDN64 peerId;
  MSISDN64 userId;
  
  float gain_;      //当前设定的音量

  AudioStream *audio_stream_;
  RingStream* ring_stream_;
  RtpProfile *m_profile;

  SoundCardManager *manager;    /*added by tanghailang*/

  //媒体面参数，在媒体面修改时需要引用
  int pt_;
    
  //[TDTECH-jinglai.li-20151202]{
  // add for encryption
  int mEncryptionType;
  int mEncryptionIndex;
  int mEnableEncryption;
  //[TDTECH-jinglai.li-20151202]{

  bool ec_;
  bool playing_;    //是否播放， muteSpeaker
  bool sending_;    //是否采集， muteMic

  bool isHoldCalled;
  bool foreverSendNat;
  
  bool isBroadcast;

  AudioStopCallback stopCallback;
  int callbackId;

  ms_thread_t audioInThread;
  ms_thread_t audioOutThread;
  ms_thread_t natProbeThread; 
  BoostSemaphore natBSemaphore;
  BoostSemaphore audioInBSemaphore;
  BoostSemaphore audioOutBSemaphore;

  unsigned int packetSSRC;
  int probePacketNum;
  int gapTime;
  
  boost::mutex devMutex;
  std::string mSpeakerId;
  std::string mMicId;
  SoundCardManager *GetSoundCardManger(){return manager; }
  static void* detectAudioInFunc(void *instance);
  static void* detectAudioOutFunc(void *instance);
  static void* sendprobePacket(void* instance);

  int mediaDataSwitch;
  MediaDataCallbackFun mediaDataCallbakFuncPtr;

public:
  int Send_DTMF(char dtmf);
  void UserConfigAudio(bool send_,bool play_);
  bool ChangeSpeaker(const char* speaker_id=NULL);
  bool ChangeMic(const char* mic_id=NULL);

   private:
	   void SetAudioParams(int pattern_jitter);
protected:
	static void AudioChannelRtpCallback(struct _RtpSession *session, ...);
	static void MSFilterNotifyFunc_SoundReader(void *userdata , unsigned int id, void *arg);
	//added from TTR4.0
	static void AudioChannelStopNATProbeCallBack(void *session);
	static void AudioChannelStopCallback(void *session);
};
#endif // VOICECHANNEL_MS2_H
