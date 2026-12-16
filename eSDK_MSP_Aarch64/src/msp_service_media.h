#ifndef ESDK_MSP_SERVICE_MEDIA_H
#define ESDK_MSP_SERVICE_MEDIA_H
#pragma once

#include "json/include/json.h"
#include "mediachannel_ms2.h"
#include "media_util.h"
#include "msp_media_manager.h"
#include <boost/thread/mutex.hpp>
#include <boost/thread/thread.hpp>
#include <deque>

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

    int VideoRegionZoomIn(Json::Value& param, Json::Value& rsp);

    int GetVideoBitrate(Json::Value& param, Json::Value& rsp);

    int SetVideoFmtType(Json::Value& param, Json::Value& rsp);

	static void MediaErrorCallback(int cid, int bid);

	int CreateAudioBroadcastChannel(Json::Value &, Json::Value &);

    int CopyVideoChannel(Json::Value&, Json::Value&);

    int SetMediaMode(Json::Value& param, Json::Value& rsp);

    int StartVideoRotate(Json::Value& param, Json::Value& rsp);

    int QueryVideoInfo(Json::Value& param, Json::Value& rsp);

    int ModifyNativeWindow(Json::Value& param, Json::Value& rsp);

    int HideVideoWindow(Json::Value& param, Json::Value& rsp);

    int CallMpvInterface(Json::Value & param, Json::Value & rsp);

    int SwitchWindow(Json::Value & param, Json::Value & rsp);            // 切换远端画面与本地画面，param中cid为业务标识（字符串）
public:
	static void noticyMediaDatatoUppe(MediaData *data);
	static void asyncSendMediaDataProcess();
	static void popMediaDataDequeFront();
	static void clearMediaDataDeque();
    static int m_bid;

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
    static boost::mutex mutexMediaDataDeque;
	static std::deque<std::pair<int, uint8_t*>> m_MediaDataDeque;
	static bool asyncSendIsRuning;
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
	MEDIA_CMD_NULL_1 = 17,
	MEDIA_CMD_RECORDEND = 18,
	MEDIA_CMD_GET_VIDEO_BITRATE = 19,
    MEDIA_CMD_SET_VIDEO_FMTTYPE = 20,
    MEDIA_CMD_COPY_VIDEO_CH = 21,
    MEDIA_CMD_SET_MEDIA_MODE = 25,
    MEDIA_CMD_START_VIDEO_ROTATE = 26,
    MEDIA_CMD_QUERY_VIDEO_INFO,
    MEDIA_CMD_MODIFY_MPV_VIDEO_WINDOW,
    MEDIA_CMD_HIDE_MPV_VIDEO_WINDOW,
    MEDIA_CMD_CALL_MPV_INTERFACE,
    MEDIA_CMD_SWITCH_WINDOW,
	MEDIA_CMD_END
};

enum MEDIA_CMD_NOTIFY {
	MEDIA_NOTIFY_CMD_ERROR = 0x4000
};

enum MPV_VIDEO_EVENT {  // MPV播放界面触发的事件
	MPV_VIDEO_PTZ_BUTTON_EVENT = 65635,         // 云台基础操作事件
	MPV_VIDEO_DISPATCH_EVENT = 65636,           // 视频分发事件
	MPV_VIDEO_PTZ_3D_EVENT,                     // 3D云台操控事件
	MPV_VIDEO_PTZ_PRESET_EVENT,                 // 云台预置点操作事件
	MPV_VIDEO_UP_DOWN_WALL_EVENT,               // 视频上墙、下墙事件
	MPV_VIDEO_ROTATE_EVENT = 65640,             // 视频旋转事件
	MPV_VIDEO_SNIP_EVENT,                       // 视频截图事件
	MPV_VIDEO_MUTE_EVENT,                       // 静音事件
	MPV_VIDEO_CLOSE_EVENT,                      // 视频结束事件
};

typedef struct {
    unsigned int cmd;

    int (MspServiceMedia::*classFun)(Json::Value &, Json::Value &);
} MSP_SERVICE_MEDIA_HANDLER;
#endif //ESDK_MSP_SERVICE_MEDIA_H