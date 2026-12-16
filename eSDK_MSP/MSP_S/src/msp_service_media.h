#ifndef ESDK_MSP_SERVICE_MEDIA_H
#define ESDK_MSP_SERVICE_MEDIA_H
#pragma once

#include "json.h"
#include "mediachannel_ms2.h"
#include "media_util.h"
#include "msp_media_manager.h"
#include "kmc_client.h"
#include <boost/thread/mutex.hpp>
#include <boost/thread/thread.hpp>
#include <deque>

#include <windows.h>
#include <psapi.h>
#include <stdio.h>

using namespace std;
typedef VoiceChannelMS2* MspAudioChannel;
typedef VideoChannelMS2* MspVideoChannel;

typedef struct {
    string callNumber;
    MspAudioChannel audioChannel;
} AudioChannelStruct;

typedef map<MSISDN64, AudioChannelStruct*> MSP_RES_AC;
typedef map<MSISDN64, MspVideoChannel> MSP_RES_VC;
typedef map<INT64, MspVideoProjector*> MSP_RES_RENDER;
typedef vector<char *> OUTPUT_LIST;
typedef vector<char *> INPUT_LIST;
typedef struct {
    string outputDevInfo = "";
    string inputDevInfo = "";
} DeviceInfo;
typedef map<string, DeviceInfo> MSP_SOUND_DEVICE;

typedef enum ReocrdMode {
	P2P = 0,
	GROUPCALL,
	VIDEOMONITOR,
	VIDEOP2P,
    WINDOW
}ReocrdMode;

class MsgDispatcher;
class MspServiceMedia {
public:
    MspServiceMedia(int cid, MsgDispatcher* pMsgDispatcher);

    ~MspServiceMedia();

    bool ProcessRecvMsg(Json::Value &, Json::Value &);

    int CreateAudioChannel(Json::Value &, Json::Value &);

    int DeleteAudioChannel(Json::Value &, Json::Value &);

    int HoldAudioChannel(Json::Value &param, Json::Value &rsp);

    int MuteAudioChannel(Json::Value &param, Json::Value &rsp);

	int MuteAudioMic(Json::Value &param, Json::Value &rsp);

    int QuietAudioChannel(Json::Value &param, Json::Value &rsp);

	int CreateVideoChannel(Json::Value &, Json::Value &);

    int DeleteVideoChannel(Json::Value &, Json::Value &);

    int MspGetAudioVolume(Json::Value &param, Json::Value &rsp);

    int MspSetAudioVolume(Json::Value &param, Json::Value &rsp);
	
	int MspAssignSoundCard(Json::Value &param, Json::Value &rsp);

	int MspQuerySoundDevice(Json::Value &param, Json::Value &rsp);

	int MspDialAgain(Json::Value &, Json::Value &);

	int ReleaseAllChannel(Json::Value &, Json::Value &);

	int ShowWindowOnTop(Json::Value &, Json::Value &);

	int Snapshot(Json::Value &param, Json::Value &rsp);

	int StartLocalRecord(Json::Value &param, Json::Value &rsp);

	int StopLocalRecord(Json::Value &param, Json::Value &rsp);

    int VideoRegionZoomIn(Json::Value& param, Json::Value& rsp);

    int GetVideoBitrate(Json::Value& param, Json::Value& rsp);

    int SetVideoFmtType(Json::Value& param, Json::Value& rsp);

	static void MediaErrorCallback(int cid, int bid);
	static void StartMediaErrorFlushLoop();


	int CreateAudioBroadcastChannel(Json::Value &param, Json::Value &rsp);

    int CopyVideoChannel(Json::Value &param, Json::Value &rsp);
    int SetLocalRecordParam(Json::Value &param, Json::Value &rsp);

    static void SpsPpsDataCallback(SpsPpsCallbackData* spspps_info);
    static int m_bid;
    void SetBid(int bid);

    int StartWindowShare(Json::Value& param, Json::Value& rsp);
    int StopWindowShare(Json::Value& param, Json::Value& rsp);
	int StartVideoRotate(Json::Value& param, Json::Value& rsp);
	int QueryVideoInfo(Json::Value& param, Json::Value& rsp);
	VideoChannelMS2* GetVideoChannelPtr(int cid);
	int SetMediaMode(Json::Value& param, Json::Value& rsp);
	int SetVideoResizeMode(Json::Value& param, Json::Value& rsp);
	int WavTransferPcm(Json::Value& param, Json::Value& rsp);
	int SwitchWindow(Json::Value& param, Json::Value& rsp);
public:
	// Global video filter switch (not session-level, set by device cmd 0x2000F; initial value from dcconf.ini [control] openfilter)
	static int GetGlobalOpenfilter();
	static void SetGlobalOpenfilter(int openfilter);
	//后台巡检线程：进程启动时由main()拉起，周期采样系统总体CPU使用率（0~100），写入g_lastSysCpu供业务线程读取
	static void CpuPatrolProcess();
	static void noticyMediaDatatoUppe(MediaData *data);
	static void noticyAudioMediaDatatoUppe(MediaData *data);
	static void asyncSendMediaDataProcess();
	static void popMediaDataDequeFront();
	static void clearMediaDataDeque();
    
protected:
    int AddVoiceChannel(MspAudioChannel ch, const char *local_ip, int local_port, const char *remote_ip,
                        int remote_port, int payload, unsigned int ssrc, const char *fmtp = NULL,
                        int jitter = 20, bool ec = true, int bitrate = 8000);

	VoiceChannelMS2* GetVoiceChannel(int cid);
	VideoChannelMS2* GetVideoChannel(int cid);

private:
	void CopyCardInfoToList();
    long long stringToLL(std::string str);
    bool GetCid(Json::Value& root);
    int GetProcessMemoryUsage(); // 获取当前进程使用内存（私有内存PrivateUsage，单位KB，进程级）
    int CheckFilterResourceLimit(int mem, int mem_threshold_kb, double cpu, int cpu_threshold);

private:
	int id;
    boost::mutex mutexRes;
    MSP_RES_AC voiceChannelMap;
	MSP_SOUND_DEVICE soundDeviceMap;
    MSP_RES_VC videoChannelMap;
    atomic_bool quietFlag;
    OUTPUT_LIST output_list;
    INPUT_LIST input_list;
	bool bLocalVideo = false;
	std::map<INT64, std::shared_ptr<boost::thread>> m_WssFlowSendThreadsMap;
    MsgDispatcher* m_pMsgDispatcher;
    std::map<int, int> m_UserWindowId2CidMap;// userWindowId cid 
    std::map<INT64, unsigned char*> m_CidAudioBroadcastBufferMap;
    std::vector<AudioChannelStruct*> m_zombieAudioChannels;  // V1121.09: Teardown 超时后保留的通道，避免释放后仍被后台线程访问
	static boost::mutex s_mediaErrMutex;                    // V1121.09(P1-5): 媒体错误回调队列锁
	static std::vector<std::pair<int, int> > s_mediaErrQueue;  // V1121.09(P1-5): <cid,bid> 待发送队列
	static bool s_mediaErrThreadStarted;                    // V1121.09(P1-5): 发送线程是否已启动
	static boost::mutex mutexMediaDataDeque;
	static std::deque<std::pair<int, uint8_t*>> m_MediaDataDeque;
	static bool asyncSendIsRuning;

    // KMC 客户端（封装 KMC SDK 交互）
    KmcClient m_kmcClient;
};


enum MEDIA_CMD{
    MEDIA_CMD_BEGIN = 0,
    MEDIA_CMD_CREATE_AUDIO_CH,
    MEDIA_CMD_DELETE_AUDIO_CH,
    MEDIA_CMD_CREATE_VIDEO_CH,
    MEDIA_CMD_DELETE_VIDEO_CH,
    MEDIA_CMD_HOLD_AUDIO_CH,
    MEDIA_CMD_MUTE_AUDIO_CH,
    MEDIA_CMD_QUIET_AUDIO_CH,
    DEVICE_CMD_GET_AUDIO_GAIN,
    DEVICE_CMD_SET_AUDIO_GAIN,
	DEVICE_CMD_ASSIGN_DEVICE,
	DEVICE_CMD_QUERY_DEVICE,
    MEDIA_CMD_DIAL_AGAIN = 12,
	MEDIA_CMD_MUTE_AUDIO_MIC = 13,
	MEDIA_CMD_RELEASE_ALL_CHANNEL = 14,
	MEDIA_CMD_WINDOW_SHOW_TOP = 15,
	MEDIA_CMD_SNAPSHOT = 16,
	MEDIA_CMD_RECORDSTART = 17,
	MEDIA_CMD_RECORDEND = 18,
	MEDIA_CMD_GET_VIDEO_BITRATE = 19,
    MEDIA_CMD_SET_VIDEO_FMTTYPE = 20,
    MEDIA_CMD_COPY_VIDEO_CH = 21,
    MEDIA_CMD_SET_RECORD_PATH = 22,
    MEDIA_CMD_START_WINDOW_SHARE = 23,
    MEDIA_CMD_STOP_WINDOW_SHARE = 24,
	MEDIA_CMD_SET_MEDIA_MODE,
	MEDIA_CMD_START_VIDEO_ROTATE,
	MEDIA_CMD_QUERY_VIDEO_INFO,
	MEDIA_CMD_SET_VIDEO_RESIZE_MODE,
	MEDIA_CMD_WAV_TRANSFER_PCM,
	MEDIA_CMD_CALL_MSP_INTERFACE,
	MEDIA_CMD_SWITCH_WINDOW,
	MEDIA_CMD_END
};

enum MEDIA_CMD_NOTIFY {
	MEDIA_NOTIFY_CMD_ERROR = 0x4000
};

typedef struct {
    unsigned int cmd;

    int (MspServiceMedia::*classFun)(Json::Value &, Json::Value &);
} MSP_SERVICE_MEDIA_HANDLER;
#endif //ESDK_MSP_SERVICE_MEDIA_H