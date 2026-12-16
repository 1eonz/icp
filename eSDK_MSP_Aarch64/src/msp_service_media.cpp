#include <stdlib.h>
#include <stdio.h>
#include "common/msp_common_def.h"
#include "msp_service_s.h"
#include "msp_service_media.h"
#include "MsgDispatcher.h"
#include "media_util.h"
#include "voicechannel_ms2.h"
#include <algorithm>
#include <cmath>
#include <thread>
#include <chrono>
#include <boost/thread/locks.hpp>
#include "WsManager.h"
#include "AppContext.h"
#include "mediasdk/yuvframeBuffer.h"
#include "pushflowplayer.h"
#include "render_player.h"
#include "common/semaphore.h"
#include "common/eSDK_Securec2.h"
#include <string>
#include <boost/beast/core/detail/base64.hpp>
#include <boost/archive/iterators/base64_from_binary.hpp>
#include <boost/archive/iterators/binary_from_base64.hpp>
#include <boost/archive/iterators/transform_width.hpp>
#include "mpv_player.h"
#include "mediasdk/include/lpconfig.h"

int globalVolume = 0;
int MspServiceMedia::m_bid = -1;
bool MspServiceMedia::asyncSendIsRuning = false;
std::deque<std::pair<int, uint8_t*>> MspServiceMedia::m_MediaDataDeque;
boost::mutex MspServiceMedia::mutexMediaDataDeque;

extern std::map<int, VideoWindowInfo> m_Hwnd2WindowInfoMap;// windowHandle windowInfo
extern std::mutex m_Hwnd2WindowInfoMapLock;
const MSP_SERVICE_MEDIA_HANDLER MspSrvMediaHandler[] =
{
        {MEDIA_CMD_BEGIN, nullptr},
        {MEDIA_CMD_CREATE_AUDIO_CH, &MspServiceMedia::CreateAudioChannel},
        {MEDIA_CMD_DELETE_AUDIO_CH, &MspServiceMedia::DeleteAudioChannel},
        {MEDIA_CMD_CREATE_VIDEO_CH, &MspServiceMedia::CreateVideoChannel},
        {MEDIA_CMD_DELETE_VIDEO_CH, &MspServiceMedia::DeleteVideoChannel},
        {MEDIA_CMD_HOLD_AUDIO_CH, &MspServiceMedia::HoldAudioChannel},
        {MEDIA_CMD_MUTE_AUDIO_CH, &MspServiceMedia::MuteAudioChannel},
        {MEDIA_CMD_QUIET_AUDIO_CH, &MspServiceMedia::QuietAudioChannel},
        {DEVICE_CMD_GET_AUDIO_GAIN, &MspServiceMedia::MspGetAudioVolume},
        {DEVICE_CMD_SET_AUDIO_GAIN, &MspServiceMedia::MspSetAudioVolume},
		{DEVICE_CMD_ASSIGN_DEVICE,  &MspServiceMedia::MspAssignSoundCard},
		{DEVICE_CMD_QUERY_DEVICE,   &MspServiceMedia::MspQuerySoundDevice},
        {MEDIA_CMD_DIAL_AGAIN, &MspServiceMedia::MspDialAgain},
        {MEDIA_CMD_MUTE_AUDIO_MIC, &MspServiceMedia::MuteAudioMic},
		{MEDIA_CMD_RELEASE_ALL_CHANNEL, &MspServiceMedia::ReleaseAllChannel},
		{MEDIA_CMD_WINDOW_SHOW_TOP, &MspServiceMedia::ShowWindowOnTop},
		{MEDIA_CMD_SNAPSHOT, &MspServiceMedia::Snapshot},
		{MEDIA_CMD_NULL_1, nullptr},
		{MEDIA_CMD_RECORDEND, nullptr},
		{MEDIA_CMD_GET_VIDEO_BITRATE, &MspServiceMedia::GetVideoBitrate},
		{MEDIA_CMD_SET_VIDEO_FMTTYPE, &MspServiceMedia::SetVideoFmtType},
		{MEDIA_CMD_COPY_VIDEO_CH, &MspServiceMedia::CopyVideoChannel},
		{MEDIA_CMD_NULL_1, nullptr},
		{MEDIA_CMD_NULL_1, nullptr},
		{MEDIA_CMD_NULL_1, nullptr},
		{MEDIA_CMD_SET_MEDIA_MODE, &MspServiceMedia::SetMediaMode},
		{MEDIA_CMD_START_VIDEO_ROTATE, &MspServiceMedia::StartVideoRotate},
        {MEDIA_CMD_QUERY_VIDEO_INFO, &MspServiceMedia::QueryVideoInfo},
        {MEDIA_CMD_MODIFY_MPV_VIDEO_WINDOW, &MspServiceMedia::ModifyNativeWindow},
        {MEDIA_CMD_HIDE_MPV_VIDEO_WINDOW, &MspServiceMedia::HideVideoWindow},
        {MEDIA_CMD_CALL_MPV_INTERFACE, &MspServiceMedia::CallMpvInterface},
        {MEDIA_CMD_SWITCH_WINDOW, &MspServiceMedia::SwitchWindow},
        {MEDIA_CMD_END, nullptr},
};

typedef struct _closeMsg {
	int cmd;
	int sessionId;
	int userWindowId;
	int windowHandle;
}CLOSEMSG;

void sendMpvEvent2Jssdk(Json::Value &eventJson)
{
	std::string strMpvEvent = "";
	switch (eventJson["rsp"].asInt()) {
		case MPV_VIDEO_PTZ_BUTTON_EVENT:
		{
			strMpvEvent = "{\
			\"rsp\" : " + std::to_string(0x10100) + ",\
			\"to\" : \"" + eventJson["peerUser"].asString() + "\",\
			\"act\" : \"" + eventJson["act"].asString() + "\",\
			\"value\" : \"" + eventJson["value"].asString() + "\",\
			\"body\" : \"" + eventJson["body"].asString() + "\",\
			\"description\" : \"" + eventJson["type"].asString() + "\"\
			}";
		}	
		break;		
		case MPV_VIDEO_DISPATCH_EVENT:
		{
			strMpvEvent = "{\
			\"rsp\" : " + std::to_string(0x10101) + ",\
			\"act\" : " + eventJson["act"].asString() + ",\
			\"src\" : \"" + eventJson["peerUser"].asString() + "\",\
			\"description\" : \"" + eventJson["type"].asString() + "\"\
			}";
		}	
		break;		
		case MPV_VIDEO_PTZ_3D_EVENT:
		{
			strMpvEvent = "{\
			\"rsp\" : " + std::to_string(0x10102) + ",\
			\"act\" : " + eventJson["act"].asString() + ",\
			\"to\" : " + eventJson["peerUser"].asString() + ",\
			\"win_w\" : " + eventJson["win_w"].asString() + ",\
			\"win_h\" : " + eventJson["win_h"].asString() + ",\
			\"center_x\" : " + eventJson["center_x"].asString() + ",\
			\"center_y\" : " + eventJson["center_y"].asString() + ",\
			\"zoom_w\" : " + eventJson["zoom_w"].asString() + ",\
			\"zoom_h\" : " + eventJson["zoom_h"].asString() + ",\
			\"description\" : \"" + eventJson["type"].asString() + "\"\
			}";
		}
		break;	
		case MPV_VIDEO_PTZ_PRESET_EVENT:
		{
			strMpvEvent = "{\
			\"rsp\" : " + std::to_string(0x10103) + ",\
			\"act\" : " + eventJson["act"].asString() + ",\
			\"to\" : " + eventJson["peerUser"].asString() + ",\
			\"description\" : \"" + eventJson["type"].asString() + "\"\
			}";
		}
		break;	
		case MPV_VIDEO_UP_DOWN_WALL_EVENT:
		{
			strMpvEvent = "{\
			\"rsp\" : " + std::to_string(0x10104) + ",\
			\"act\" : " + eventJson["act"].asString() + ",\
			\"src\" : \"" + eventJson["peerUser"].asString() + "\",\
			\"type\" : " + (eventJson["act"].asString() == "24" ? "0" : "1") + ",\
			\"description\" : \"" + eventJson["type"].asString() + "\"\
			}";
		}
		break;	
		case MPV_VIDEO_ROTATE_EVENT:
		{
			strMpvEvent = "{\
			\"rsp\" : " + std::to_string(0x10105) + ",\
			\"act\" : " + eventJson["act"].asString() + ",\
			\"cid\" : " + eventJson["cid"].asString() + ",\
			\"direction\" : 0,\
			\"description\" : \"" + eventJson["type"].asString() + "\"\
			}";
		}
		break;	
		case MPV_VIDEO_SNIP_EVENT:
		{
			strMpvEvent = "{\
			\"rsp\" : " + std::to_string(0x10106) + ",\
			\"cid\" : \"" + eventJson["cid"].asString() + "\",\
			\"act\" : " + eventJson["act"].asString() + ",\
			\"src\" : " + eventJson["peerUser"].asString() + ",\
			\"description\" : \"" + eventJson["type"].asString() + "\"\
			}";
		}
		break;
		case MPV_VIDEO_MUTE_EVENT:
		{
			strMpvEvent = "{\
			\"rsp\" : " + std::to_string(0x10107) + ",\
			\"cid\" : \"" + eventJson["cid"].asString() + "\",\
			\"mute\" : " + eventJson["mute"].asString() + ",\
			\"description\" : \"" + eventJson["type"].asString() + "\"\
			}";
		}
		break;
		case MPV_VIDEO_CLOSE_EVENT:
		{
			strMpvEvent =  "{\
			\"rsp\" : 20480,\
			\"cid\" : \"" + eventJson["cid"].asString() + "\",\
			\"windowHandle\" : " + eventJson["cid"].asString() + ",\
			\"description\" : \"" + eventJson["type"].asString() + "\"\
			}";
		}	
		break;
		default:
		break;
	}
	WsManager::getInstance()->send(eventJson["ws_session_id"].asInt(), strMpvEvent);
}

// 回调函数实现 - 接收 Json::Value 指针
void HandleMpvEventCallback(Json::Value* eventJson) {
    if (!eventJson) return;
    
    try {
        // 直接使用 Json::Value 对象，无需解析
        MSP_LOG_INFO << "GET_MPV_EVENT: " << (*eventJson)["event_name"].asString() << ", ws_session_id: " << (*eventJson)["data"]["ws_session_id"].asInt();
        
        // 访问视频统计信息
        const Json::Value& stats = (*eventJson)["video_stats"];
        MSP_LOG_INFO << "bitrate: " << stats["bitrate"].asDouble() << " kbps" << ", frame/s: " << stats["fps"].asDouble() << " fps";
        
        // 如果有数据字段，处理特定事件
        if (eventJson->isMember("data")) {
            Json::Value& data = (*eventJson)["data"];
			int iEventID = (*eventJson)["event_id"].asInt();
            
            // 处理 ptz面板按键消息
			if (data["type"].asString() == "ptz_button_click") { 
				int act = std::stoi(data["act"].asString());
				switch (act) {
					case 16: // 云台预置位按键被按下(设置、调用、清空)
					case 17:
					case 18:
						data["rsp"] = MPV_VIDEO_PTZ_PRESET_EVENT;
					break;
					case 19: // 3D云台按键被按下(拉框放大、拉框缩小)
					case 20: 
						data["rsp"] = MPV_VIDEO_PTZ_3D_EVENT;
					break;
					case 23: // 视频分发按键被按下
						data["rsp"] = MPV_VIDEO_DISPATCH_EVENT;
					break;
					case 24: // 视频上墙按键被按下
					case 25: // 视频下墙按键被按下
						data["rsp"] = MPV_VIDEO_UP_DOWN_WALL_EVENT;
					break;
					case 26: // 视频旋转按键被按下
						data["rsp"] = MPV_VIDEO_ROTATE_EVENT;
					break;
					case 27: // 视频截图按键被按下
						data["rsp"] = MPV_VIDEO_SNIP_EVENT;
					break;
					case 28: // 静音按键被按下
						data["rsp"] = MPV_VIDEO_MUTE_EVENT;
					break;
					case 29: // 结束业务按键被按下
						data["rsp"] = MPV_VIDEO_CLOSE_EVENT;
					break;
					default: // ptz云台基础操作
						data["rsp"] = MPV_VIDEO_PTZ_BUTTON_EVENT;
					break;
				}
				sendMpvEvent2Jssdk(data);
			} // 处理 日志消息
            else if (iEventID == MPV_EVENT_LOG_MESSAGE) {
                MSP_LOG_INFO << "mpv log: cid =" << data["cid"].asUInt64() << ", content: " << data["text"].asString();
            } // 处理 挂断、结束事件
            else if (iEventID == MPV_EVENT_SHUTDOWN || iEventID == MPV_EVENT_END_FILE) {
				data["rsp"] = MPV_VIDEO_CLOSE_EVENT;
                MSP_LOG_INFO << "video monitor close: cid =" << data["cid"].asUInt64() << ", EventId: " << iEventID;
				sendMpvEvent2Jssdk(data);
            }
        }
        
        // 重要：回调函数必须负责删除这个指针！
        delete eventJson;
        
    } catch (const std::exception& e) {
        MSP_LOG_INFO << "回调处理异常: " << e.what();
        delete eventJson;  // 确保异常时也删除
    }
}

DWORD SendCloseMsgThread(void* pParam)
{
	CLOSEMSG* pCloseMsg = (CLOSEMSG*)pParam;
	char cmdBuf[20] = "";
	char userWindowIdBuf[20] = "";
	char windowHandleBuf[20] = "";
	std::stringstream ss; 
	std::string strTmp = "";
	ss << pCloseMsg->cmd;
	strTmp = ss.str();
	snprintf(cmdBuf,sizeof(cmdBuf),"%s", strTmp.c_str());	
	ss << pCloseMsg->userWindowId;
	strTmp = ss.str();
	snprintf(userWindowIdBuf,sizeof(userWindowIdBuf),"%s", strTmp.c_str());
	ss << pCloseMsg->windowHandle;
	strTmp = ss.str();
	snprintf(windowHandleBuf,sizeof(windowHandleBuf),"%s", strTmp.c_str());
	Sleep(50);
	std::string strCloseRep =
		"{\
			\"rsp\" : " + std::string(cmdBuf) + ",\
			\"result\" : " + std::string("0") + ",\
			\"windowHandle\" : " + std::string(windowHandleBuf) + ",\
			\"userWindowId\" : " + std::string(userWindowIdBuf) + ",\
			\"isNeedDestroyWindow\" : " + std::string("true") + "\
		}";
	WsManager::getInstance()->send(pCloseMsg->sessionId, strCloseRep);
	delete pCloseMsg;
	return 0;
}

BOOST_LOG_INLINE_GLOBAL_LOGGER_INIT(MediaSDKLog, LogType)
{
    return LogType(keywords::channel = "mediaSDK");
}

void MspExit()
{
    mediasdk_exit();
    //SDL_Quit();
}


MspServiceMedia::MspServiceMedia(int cid, MsgDispatcher *pMsgDispatcher) : id(cid), m_pMsgDispatcher(pMsgDispatcher)
{
    MSP_LOG_ENTER;
    quietFlag.store(false);
	m_WssFlowSendThreadsMap.clear();
    //query sound Card
    MSList *lst = NULL;
    if (mediasdk_getAudioDev(&lst, false))
    {
        MSList *sp = lst;
        while (sp != NULL)
        {

			char *outDev=new  char[MEDIA_SDK_MAX_DEV_NAME];
			eSDK_STRNCPY(outDev, MEDIA_SDK_MAX_DEV_NAME, (char*)sp->data, MEDIA_SDK_MAX_DEV_NAME);
            output_list.push_back(outDev);
            sp = sp->next;
        }
        mediasdk_freeList(lst);
        lst = NULL;
    }
    if (mediasdk_getAudioDev(&lst, true))
    {
        MSList *mic = lst;
        while (mic != NULL)
        {

			char *inDev = new  char[MEDIA_SDK_MAX_DEV_NAME];
			eSDK_STRNCPY(inDev, MEDIA_SDK_MAX_DEV_NAME, (char*)mic->data, MEDIA_SDK_MAX_DEV_NAME);
            input_list.push_back(inDev);
            mic = mic->next;
        }
        mediasdk_freeList(lst);
        lst = NULL;
    }
	m_bid = id;
    asyncSendIsRuning = false;
	clearMediaDataDeque();
	m_UserWindowId2CidMap.clear();
    MSP_LOG_EXIT;
}


MspServiceMedia::~MspServiceMedia()
{
    MSP_LOG_ENTER;
    Json::Value param, rsp;
    ReleaseAllChannel(param, rsp);
    MSP_LOG_EXIT;
}

bool MspServiceMedia::ProcessRecvMsg(Json::Value &root, Json::Value &jsonRsp) {
    MSP_LOG_INFO << "MspServiceMedia msg: " << root.toStyledString();
    unsigned int ret = 404;
    try {
        unsigned int cmd = (0xFFFF & root["cmd"].asUInt());
        if ((cmd <= MEDIA_CMD_BEGIN) || (cmd >= MEDIA_CMD_END)) {
            return false;
        }
        ret = (this->*(MspSrvMediaHandler[cmd].classFun))(root["param"], jsonRsp);
        if (ret == MSP_NO_RSP) {
            return false;
        }
        jsonRsp["description"] = root["description"];
        jsonRsp["rsp"] = root["cmd"].asUInt();
        jsonRsp["result"] = Json::Value(ret);
        return true;
    }
    catch (...) {
        MSP_LOG_ERROR << "process msg failed!";
        return false;
    }
    return false;
}

// 查询声卡信息并保存到列表中
void MspServiceMedia::CopyCardInfoToList() {
	output_list.clear();
	input_list.clear();
	//query sound Card
	MSList *lst = NULL;
	if (mediasdk_getAudioDev(&lst, false))
	{
		MSList *sp = lst;
		while (sp != NULL)
		{
			char *outDev = new  char[MEDIA_SDK_MAX_DEV_NAME];
			eSDK_STRNCPY(outDev, MEDIA_SDK_MAX_DEV_NAME, (char*)sp->data, MEDIA_SDK_MAX_DEV_NAME);
			output_list.push_back(outDev);
			sp = sp->next;
		}
		mediasdk_freeList(lst);
		lst = NULL;
	}
	if (mediasdk_getAudioDev(&lst, true))
	{
		MSList *mic = lst;
		while (mic != NULL)
		{
			char *inDev = new  char[MEDIA_SDK_MAX_DEV_NAME];
			eSDK_STRNCPY(inDev, MEDIA_SDK_MAX_DEV_NAME, (char*)mic->data, MEDIA_SDK_MAX_DEV_NAME);
			input_list.push_back(inDev);
			mic = mic->next;
		}
		mediasdk_freeList(lst);
        lst = NULL;
	}
}

void MspServiceMedia::MediaErrorCallback(int cid, int bid)
{
	MSP_LOG_ERROR << "MspServiceMedia::MediaErrorCallback cid: " << cid;
	Json::Value jsonRsp;
	jsonRsp["description"] = "msp_media_error";
	jsonRsp["rsp"] = MEDIA_NOTIFY_CMD_ERROR;
	jsonRsp["resID"] = cid;
	WsManager::getInstance()->send(bid, jsonRsp.toStyledString());
}

int MspServiceMedia::CreateAudioChannel(Json::Value &param, Json::Value &rsp)
{
    boost::mutex::scoped_lock guard(mutexRes);
    INT64 resID = param["resID"].asInt64();
	string number = "";
	if (param["mediaInfo"]["number"].type() != Json::nullValue) {
		number = param["mediaInfo"]["number"].asCString();
	}

	if (param["mediaInfo"]["audioFile"].type() != Json::nullValue) {
		return CreateAudioBroadcastChannel(param, rsp);
	}

    const char *remoteIP = param["mediaInfo"]["remoteIP"].asCString();
    const char *localIP = param["mediaInfo"]["localIP"].asCString();
    INT32 remotePort = param["mediaInfo"]["remotePort"].asInt();
    INT32 localPort = param["mediaInfo"]["localPort"].asInt();
    INT32 playload = param["mediaInfo"]["playload"].asInt();
    UINT32 ssrc = 0;
    int ret = 0;
    if (param["mediaInfo"]["ssrc"].type() != Json::nullValue) {
        ssrc = param["mediaInfo"]["ssrc"].asUInt();
    }
    rsp["resID"] = param["resID"];

	long long user = 0;
	long long peerUser = 0;

	
	if (param["mediaInfo"].isMember("user")) {
		user = stringToLL(param["mediaInfo"]["user"].asString());
	}

	if (param["mediaInfo"].isMember("peerUser")) {
		peerUser = stringToLL(param["mediaInfo"]["peerUser"].asString());
	}

	MSP_LOG_INFO << "CreateAudioChannel: user: "<<user<<" peerUser: "<< peerUser;
	MSP_LOG_INFO << "CreateAudioChannel: " << resID;

    MSP_RES_AC::iterator it = voiceChannelMap.find(resID);
    if (it != voiceChannelMap.end()) {
        MSP_LOG_WARNING << "voice channel: " << resID << " already exist";
        return MSP_ERR_RESOURCE_EXIST;
    }
    MspAudioChannel ch(new VoiceChannelMS2(resID));
    if (ch == NULL) {
        MSP_LOG_ERROR << "create voice channel failed!";
        return MSP_ERR_NO_RESOURCE;
    }
    
	ch->setMediaDataCallbakFun(MspServiceMedia::noticyMediaDatatoUppe);
	ch->SetUser(user, peerUser);
	
	CopyCardInfoToList();
    // 此处判断通过号码查询到的声卡信息和本地声卡信息是否一致,不是返回事件说明,但不影响媒体通道的建立
    std::string speaker ="";
	std::string mic = "";
	bool isNumberNeed = true;

	if (!number.empty()) {
		if (soundDeviceMap.size() != 0) {
			if (soundDeviceMap.find(number) != soundDeviceMap.end()) {
				auto info = soundDeviceMap[number];
				if (!info.outputDevInfo.empty()) {
					auto tempSpeaker = info.outputDevInfo;
					bool isOuputExist = false;
					OUTPUT_LIST::iterator outIt;
					for (outIt = output_list.begin(); outIt != output_list.end(); ++outIt) {
						if (strncmp(*outIt, tempSpeaker.c_str(), MEDIA_SDK_MAX_DEV_NAME) == 0) {
							isOuputExist = true;
							break;
						}
					}
					if (isOuputExist) {
						speaker = tempSpeaker;
					}
					else {
						isNumberNeed = false;
						rsp["errDesc"].append("Output Sound Card Info is Change");
					}
				}

				if (!info.inputDevInfo.empty()) {
					auto tempMic = info.inputDevInfo;

					bool isInputExist = false;
					OUTPUT_LIST::iterator inIt;
					for (inIt = input_list.begin(); inIt != input_list.end(); ++inIt) {
						if (strncmp(*inIt, tempMic.c_str(), MEDIA_SDK_MAX_DEV_NAME) == 0) {
							isInputExist = true;
							break;
						}
					}
					if (isInputExist) {
						mic = tempMic;
					}
					else {
						isNumberNeed = false;
						rsp["errDesc"].append("Input Sound Card Info is Change");
					}
				}
				if (!isNumberNeed) {
					soundDeviceMap.erase(number);
				}
			}
		}


	}

	MSP_LOG_INFO << "soundCardMap.size = " << soundDeviceMap.size();
	if (speaker.empty()) {
		MSP_LOG_INFO << "speaker is NULL";
	}
	else
	{
		MSP_LOG_INFO << "speaker is " << speaker;
	}

	if (mic.empty()) {
		MSP_LOG_INFO << "mic is NULL";
	}
	else {
		MSP_LOG_INFO << "mic is " << mic;
	}

    ret = ch->BuildAudio(localPort, remoteIP, remotePort, playload, NULL, 80, true, 0, NULL, 1, localIP, speaker.empty()?NULL:speaker.c_str(), mic.empty()?NULL:mic.c_str());
    MSP_LOG_INFO << "BuildAudio: ret= " << ret;
    if (ret != 0) {
        MSP_LOG_ERROR << "BuildAudio failed, ret =" << ret;
        return ret;
    }

    bool bsending = true;
    if (!param["mediaInfo"]["recvOnly"].empty())
    {
        bsending = !param["mediaInfo"]["recvOnly"].asBool();
    }
    ch->UserConfigAudio(bsending, !quietFlag.load());

    ch->sendAudio_probePacket(ssrc, 5, 5000);    

    // 如果設置了全局變量，新的音頻通道要統一設置成改音量
	if (globalVolume != 0) {
		float realVolume = (float)((globalVolume / 2.5) - 20);
		ch->SetPlaybackGainDB(realVolume);
	}
	AudioChannelStruct *audioStruct = new AudioChannelStruct();
	audioStruct->callNumber = number;
	audioStruct->audioChannel = ch;
	voiceChannelMap[resID] = audioStruct;
	auto vit = videoChannelMap.find(resID);
	if(vit == videoChannelMap.end()){
		ch->registerErrorCallback(MediaErrorCallback, id);
	}
    //voiceChannelMap.insert(MSP_RES_AC::value_type(resID, ch));
    return ret;
}


int MspServiceMedia::CreateAudioBroadcastChannel(Json::Value &param, Json::Value &rsp)
{
	MSP_LOG_INFO << "CreateAudioBroadcastChannel enter";

	INT64 resID = param["resID"].asInt64();
	string number = "";
	if (param["mediaInfo"]["number"].type() != Json::nullValue) {
		number = param["mediaInfo"]["number"].asCString();
	}
	const char *remoteIP = param["mediaInfo"]["remoteIP"].asCString();
	const char *localIP = param["mediaInfo"]["localIP"].asCString();
	INT32 remotePort = param["mediaInfo"]["remotePort"].asInt();
	INT32 localPort = param["mediaInfo"]["localPort"].asInt();
	INT32 playload = param["mediaInfo"]["playload"].asInt();
	const char *audioFile = param["mediaInfo"]["audioFile"].asCString();
	UINT32 ssrc = 0;
	int ret = 0;
	if (param["mediaInfo"]["ssrc"].type() != Json::nullValue) {
		ssrc = param["mediaInfo"]["ssrc"].asUInt();
	}
	rsp["resID"] = param["resID"];
	MSP_RES_AC::iterator it = voiceChannelMap.find(resID);
	if (it != voiceChannelMap.end()) {
		MSP_LOG_WARNING << "voice channel: " << resID << " already exist";
		return MSP_ERR_RESOURCE_EXIST;
	}
	MspAudioChannel ch(new VoiceChannelMS2(resID));
	if (ch == NULL) {
		MSP_LOG_ERROR << "create voice channel failed!";
		return MSP_ERR_NO_RESOURCE;
	}

	ret = ch->BuildAudoBroadcast(localPort, remoteIP, remotePort, playload, NULL, audioFile, NULL, localIP);
	MSP_LOG_INFO << "BuildAudio: ret= " << ret;
	if (ret != 0) {
		MSP_LOG_ERROR << "BuildAudio failed, ret =" << ret;
		return ret;
	}

	bool bsending = true;
	if (!param["mediaInfo"]["recvOnly"].empty())
	{
		bsending = !param["mediaInfo"]["recvOnly"].asBool();
	}
	ch->sendAudio_probePacket(ssrc, 5, 5000);

	AudioChannelStruct *audioStruct = new AudioChannelStruct();
	audioStruct->callNumber = number;
	audioStruct->audioChannel = ch;
	voiceChannelMap[resID] = audioStruct;
	auto vit = videoChannelMap.find(resID);
	if (vit == videoChannelMap.end()) {
		ch->registerErrorCallback(MediaErrorCallback, id);
	}

	return ret;
}

int MspServiceMedia::AddVoiceChannel(MspAudioChannel ch, const char *local_ip, int local_port, const char *remote_ip,
                                     int remote_port, int payload, unsigned int ssrc, const char *fmtp,
                                     int jitter, bool ec, int bitrate)
{
    int ret = ch->BuildAudio(local_port, remote_ip, remote_port, payload, NULL, 0, ec, 0, NULL, 1, local_ip);
    MSP_LOG_INFO << "BuildAudio: ret= " << ret;
    if (ret != 0) {
        MSP_LOG_ERROR << "BuildAudio failed, ret =" << ret;
        return ret;
    }
    ch->sendAudio_probePacket(ssrc, 5, 5000);

    ch->SetPlayout(true);
    ch->SetSend(true);

    return MSP_SUCCESS;
}


int MspServiceMedia::DeleteAudioChannel(Json::Value &param, Json::Value &rsp)
{
    MSP_LOG_ENTER;
    boost::mutex::scoped_lock guard(mutexRes);
    INT64 resID = param["resID"].asInt64();
    rsp["resID"] = param["resID"];

    auto it = voiceChannelMap.find(resID);
    if (it == voiceChannelMap.end()) {
        MSP_LOG_WARNING << "voice channel: " << resID << " not exist";
        return MSP_ERR_RESOURCE_NOT_EXIST;
    }
	auto audioStruct = it->second;
	MspAudioChannel ch = audioStruct->audioChannel;

	if (ch->IsBroadcast()) {
		ch->CancelAudoBroadcast();
	}
	else {
		ch->TeardownAudio();
	}

    voiceChannelMap.erase(it);
    delete ch;
    delete audioStruct;
    MSP_LOG_EXIT;
    return MSP_SUCCESS;
}

int MspServiceMedia::HoldAudioChannel(Json::Value &param, Json::Value &rsp)
{
    INT64 resID = param["resID"].asInt64();
    rsp["resID"] = param["resID"];

    MSP_RES_AC::iterator it = voiceChannelMap.find(resID);
    if (it == voiceChannelMap.end()) {
        MSP_LOG_WARNING << "voice channel: " << resID << " not exist";
        return MSP_ERR_RESOURCE_NOT_EXIST;
    }

    bool hold = param["hold"].asBool();
	auto audioStruct = it->second;
	MspAudioChannel ch = audioStruct->audioChannel;
    if (hold) {
        ch->audioCallHold();
    } else {
        ch->audioCallUnhold();
    }

    return MSP_SUCCESS;
}

int MspServiceMedia::MuteAudioChannel(Json::Value &param, Json::Value &rsp)
{
	INT64 resID = -1;
	if (param["resID"].type() != Json::nullValue) {
		resID = param["resID"].asInt64();
		rsp["resID"] = param["resID"];
	}
	bool mute = param["mute"].asBool();
	rsp["mute"] = mute;
	MSP_LOG_INFO << "MuteAudioChannel: resID:" << resID << ",mute" << mute;
	if (resID != -1) {
		auto it = voiceChannelMap.find(resID);
		if (it == voiceChannelMap.end()) {
			MSP_LOG_WARNING << "voice channel: " << resID << " not exist";
			return MSP_ERR_RESOURCE_NOT_EXIST;
		}

		auto audioStruct = it->second;
		MspAudioChannel ch = audioStruct->audioChannel;
		//MspAudioChannel ch = it->second;
		ch->SetSend(!mute);
		return MSP_SUCCESS;
	}
	MSP_RES_AC::iterator voiceIt;
	for (voiceIt = voiceChannelMap.begin(); voiceIt != voiceChannelMap.end(); voiceIt++) {
		auto audioStruct = voiceIt->second;
		MspAudioChannel ch = audioStruct->audioChannel;
		ch->SetSend(!mute);
	}
	return MSP_SUCCESS;

}

// 静音麦克风的操作
int MspServiceMedia::MuteAudioMic(Json::Value &param, Json::Value &rsp)
{
	INT64 resID = -1;
	if (param["resID"].type() != Json::nullValue) {
		resID = param["resID"].asInt64();
		rsp["resID"] = param["resID"];
	}
	bool mute = param["mute"].asBool();
	rsp["mute"] = mute;
	MSP_LOG_INFO << "MuteAudioMic: resID:" << resID << ",mute" << mute;
	if (resID != -1) {
		auto it = voiceChannelMap.find(resID);
		if (it == voiceChannelMap.end()) {
			MSP_LOG_WARNING << "voice channel: " << resID << " not exist";
			return MSP_ERR_RESOURCE_NOT_EXIST;
		}

		auto audioStruct = it->second;
		MspAudioChannel ch = audioStruct->audioChannel;
		ch->SetSend(!mute);
		return MSP_SUCCESS;
	}
	MSP_RES_AC::iterator voiceIt;
	for (voiceIt = voiceChannelMap.begin(); voiceIt != voiceChannelMap.end(); voiceIt++) {
		auto audioStruct = voiceIt->second;
		MspAudioChannel ch = audioStruct->audioChannel;
		ch->SetSend(!mute);
	}
	return MSP_SUCCESS;
}


int MspServiceMedia::QuietAudioChannel(Json::Value &param, Json::Value &rsp) {
	INT64 resID = param["resID"].asInt64();
	auto value = param["quiet"];
	if (value == Json::nullValue) {
		return MSP_NO_RSP;
	}
	bool quiet = param["quiet"].asBool();



	rsp["resID"] = param["resID"];
	rsp["quiet"] = quiet;

	MSP_RES_AC::iterator it;
	if (resID == -1) {
		quietFlag.store(quiet);
		for (it = voiceChannelMap.begin(); it != voiceChannelMap.end(); it++) {
			auto audioStruct = it->second;
			MspAudioChannel ch = audioStruct->audioChannel;
			ch->SetPlayout(!quiet);
		}
		return MSP_SUCCESS;
	} else {
		it = voiceChannelMap.find(resID);
		if (it == voiceChannelMap.end()) {
			MSP_LOG_WARNING << "voice channel: " << resID << " not exist";
			return MSP_ERR_RESOURCE_NOT_EXIST;
		}
		auto audioStruct = it->second;
		MspAudioChannel ch = audioStruct->audioChannel;
		ch->SetPlayout(!quiet);
	}

	return MSP_SUCCESS;
}

long long MspServiceMedia::stringToLL(std::string str)
{
    std::stringstream strStream;
    strStream << str;
    long long ll;
    strStream >> ll;
    return ll;
}

int MspServiceMedia::CreateVideoChannel(Json::Value &param, Json::Value &rsp)
{
    boost::mutex::scoped_lock guard(mutexRes);
	INT64 resID = 0; 
	const char *remoteIP = param["mediaInfo"]["remoteIP"].asCString();
	const char *localIP = param["mediaInfo"]["localIP"].asCString();
	INT32 remotePort = param["mediaInfo"]["remotePort"].asInt();
	INT32 localPort = param["mediaInfo"]["localPort"].asInt();
	INT32 playload = param["mediaInfo"]["playload"].asInt();
	INT32 iWidth = param["mediaInfo"]["width"].asInt();
	INT32 iHeight = param["mediaInfo"]["height"].asInt();
	int videoResizeMode = param["mediaInfo"]["videoResizeMode"].asInt();
	bool bVideoConfLocalWindow = true; 
    bool bIsHDVideoMode = false;
	UINT32 ssrc = 0;
	int ret = 0;
    long long user = 0;
    long long peerUser = 0;
	INT32 iUserWindowId = 0;

    if (param["mediaInfo"].isMember("user")) {
        user = stringToLL(param["mediaInfo"]["user"].asString());
    }
    MSP_LOG_INFO << "CreateVideoChannel: peerUser" ;
    if (param["mediaInfo"].isMember("peerUser")) {
        peerUser = stringToLL(param["mediaInfo"]["peerUser"].asString());
	} 
	if (param["mediaInfo"].isMember("videoConfLocalWindow")) {
		bVideoConfLocalWindow = param["mediaInfo"]["videoConfLocalWindow"].asBool();
	}
	if (!param["mediaInfo"]["userWindowId"].empty()) {
		iUserWindowId = param["mediaInfo"]["userWindowId"].asInt();
	}
	if (!param["resID"].empty()) {
		resID = param["resID"].asInt();
	}
    if (param["mediaInfo"].isMember("HDVideoMode")) {
        bIsHDVideoMode = param["mediaInfo"]["HDVideoMode"].asBool();
    }
	MSP_LOG_INFO << "-------------  CreateVideoChannel videoResizeMode:" <<  videoResizeMode << ", HDVideoMode:" << bIsHDVideoMode;
    MSP_LOG_INFO << "[CreateVideoChannel] resID:" << resID << ", userWindowId:" << iUserWindowId << ", videoConfLocalWindow:" << bVideoConfLocalWindow;

	bool isPluginsMod = false;
	bool isWssflowMod = false;
	int iMode = WINDOW_MODE_TYPE;
	if (param["mediaInfo"].isMember("mode")) {
		std::string modeValue = param["mediaInfo"]["mode"].asString();
		if (modeValue == std::string("plugins")) {
			isPluginsMod = true;
			iMode = PLUGINS_MODE_TYPE;
		}
		else if (modeValue == std::string("wssflow")) {
			isWssflowMod = true;
			iMode = WSSFLOW_MODE_TYPE;
		}
		else if (modeValue == std::string("window")) {
			iMode = WINDOW_MODE_TYPE;
		}
	}

	if (!param["mediaInfo"]["ssrc"].empty())
    {
		ssrc = param["mediaInfo"]["ssrc"].asUInt();
	}
	rsp["resID"] = param["resID"];

    bool recvOnly = false;
    if (!param["mediaInfo"]["recvOnly"].empty())
    {
        recvOnly = param["mediaInfo"]["recvOnly"].asBool();
    }
	MSP_LOG_INFO << "CreateVideoChannel: recvOnly=" << recvOnly;

	auto it = videoChannelMap.find(resID);

	if (it != videoChannelMap.end()) {
		MSP_LOG_WARNING << "video channel: " << resID << " already exist";
		return MSP_ERR_RESOURCE_EXIST;
	}

	MspVideoChannel ch = VideoChannelMS2::new_VideoChannel(resID, resID);
    MspMediaManager *mediaManager = &MspMediaManager::getInstance();
	
	ch->SetMediaManager64(mediaManager);
	ch->registerErrorCallback(MediaErrorCallback, id);
	ch->setMediaDataCallbakFun(MspServiceMedia::noticyMediaDatatoUppe);
    INT64 windHandle = NULL;
    windHandle = param["winHandle"].asInt64();
	VideoRenderPlayer* pVideoRenderPlayer = VideoRenderPlayerManager_T.getVideoRenderPlayer(resID);
    std::string fmt = "CIF";//CIF QCIF D1 720P 1080P
    if (!param["mediaInfo"]["fmt"].empty())
    {
        fmt = param["mediaInfo"]["fmt"].asCString();
        ch->SetVideoFmt(fmt);
    }
	if (NULL == pVideoRenderPlayer && WINDOW_MODE_TYPE != iMode) {
		pVideoRenderPlayer = VideoRenderPlayerManager::CreateVideoRenderPlayer(iMode, resID, user, peerUser);
		pVideoRenderPlayer->setVideoResizeMode(videoResizeMode);
        pVideoRenderPlayer->setIsHDVideoMode(bIsHDVideoMode);
		VideoRenderPlayerManager_T.addVideoRenderPlayer(resID, pVideoRenderPlayer);
		MSP_LOG_INFO << "Create new VideoRenderPlayer, cid:" << resID;
	} else {
		MSP_LOG_INFO << "get exist VideoRenderPlayer, cid:" << resID;
	}
	ch->SetUser(user, peerUser);
	ret = ch->BuildVideo(localPort, remoteIP, remotePort, playload, fmt.c_str(), 200, NULL, VideoStreamSendRecv, NULL, 1, recvOnly ? 0:1, localIP);
	if (ret != MSP_SUCCESS)
	{
		MSP_LOG_ERROR << "BuildVideo failed, ret =" << ret;
		return ret;
	}	

	//如果是视频监控业务，配置视频通道，mediastream2透传rtp包数据给msp，不要透传yuv
	if (WINDOW_MODE_TYPE == iMode && true == recvOnly) {
		ch->setVideoRenderCallbackDataType(DATATYPE_RTP);
		// 配置mpv收rtp的端口
		int port = YUVSTREAM_LISTEN_START_PORT_ID;
		for (int i = 0; i < MAX_LISTEN_PORT_TRY_COUNT; i++) {
			port =	YUVSTREAM_LISTEN_START_PORT_ID + i;
			auto itVideoChannelMap = videoChannelMap.begin();
			while (itVideoChannelMap != videoChannelMap.end()) {
				if (port == itVideoChannelMap->second->getRtpMpvRecvPort()) {
					port = 0;
					break;
				}
				itVideoChannelMap++;
			}
			if (0 != port) {
				break;
			}
			i++;
		}			
		ch->setRtpMpvRecvPort(port);

		int disableHardwareDecode = lp_config_get_int(get_cfg(DCCONFINI), "control", "hardware_decode_disable", 0);

		// 创建播放器实例
		MPVPlayer* player = new MPVPlayer(resID, id, localIP, port, playload, peerUser, disableHardwareDecode);		
		if (!player) {
			MSP_LOG_ERROR << "播放器初始化失败";
			return MSP_ERR_NO_RESOURCE;
		}
		m_Hwnd2WindowInfoMapLock.lock();
		std::map<int, VideoWindowInfo>::iterator itwinMap = m_Hwnd2WindowInfoMap.find((int)resID);
		if (itwinMap != m_Hwnd2WindowInfoMap.end()) {
			player->initWindowPostSize(itwinMap->second.x, itwinMap->second.y, itwinMap->second.width, itwinMap->second.height);
		}
		m_Hwnd2WindowInfoMapLock.unlock();

		// 向videochannel绑定mpv_player对象，配置mediastream2传送给MSP的数据类型
		ch->setMpvPlayer(player);

		// 启动播放线程
		player->start();
		
		// 设置mpv事件处理的回调函数
		player->setEventCallback(HandleMpvEventCallback);		
	} else {
		ch->setVideoRenderCallbackDataType();
	}

    ch->sendVideo_probePacket(ssrc, 5, 5000);

    // 为放映机安装播放器
	MspVideoProjector *videoRender = dynamic_cast<MspVideoProjector *> (ch->GetVideoRender64());
	if (videoRender != NULL)
	{
		videoRender->SetResourceID(user, peerUser);
        // 配置播放器
		if (WSSFLOW_MODE_TYPE == iMode) {
			std::string fmtType = param["mediaInfo"]["fmtType"].asString();
			MSP_LOG_INFO << "setFmtType=" << fmtType;
			pVideoRenderPlayer->setShowVideoConfLocalWindowFlag(bVideoConfLocalWindow);
			((PushflowRenderPlayer*)pVideoRenderPlayer)->setFmtType(fmtType, iWidth, iHeight);
			pVideoRenderPlayer->startPlay();
			videoRender->InstallVideoRenderPlayer(resID, pVideoRenderPlayer);
		}
		// else if (WINDOW_MODE_TYPE == iMode) {
		// 	((QtWindowRenderPlayer*)pVideoRenderPlayer)->CreatePlayDrive((HWND)windHandle, bVideoConfLocalWindow);
		// 	pVideoRenderPlayer->startPlay();
		// 	videoRender->InstallVideoRenderPlayer(resID, pVideoRenderPlayer);
		// }
	}
	else {
		MSP_LOG_ERROR << "not find MspVideoProjector object of cid:" << resID;
	}

	if (0 != iUserWindowId) { // 使用 用户视频窗口,创建userWindowId和cid关系，后面如果使用userWindowId可转换为cid
		iUserWindowId = param["mediaInfo"]["userWindowId"].asInt();
		std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.find(iUserWindowId);
		if (itMap != m_UserWindowId2CidMap.end()) {
			MSP_LOG_INFO << "[CreateVideoChannel] update cid, userWindowId:" << iUserWindowId << ", oldcid:" << itMap->second << " to newcid:" << resID;
			itMap->second = resID;
		}
		else {
			MSP_LOG_INFO << "[CreateVideoChannel] m_UserWindowId2CidMap insert userWindowId:" << iUserWindowId << ", resID:" << resID;
			m_UserWindowId2CidMap.insert(std::map<int, int>::value_type(iUserWindowId, resID));
		}
	}

	MSP_LOG_INFO << __LINE__<<" "<< param["mediaInfo"]["rtsSSrc"];
    if (!param["mediaInfo"]["rtsSSrc"].empty())
    {
        UINT32 rtsSSrc = param["mediaInfo"]["rtsSSrc"].asUInt();
        VideoStream_RtpRtx video_rtp_rtx;
        video_rtp_rtx.rtprtx_ssrc = rtsSSrc;
        video_rtp_rtx.rtprtx_enable = 1;
        video_rtp_rtx.rtprtx_max_check_time = 1000;

        video_rtp_rtx.congestdelay_thd = 50;
        video_rtp_rtx.sumjitter_param = 1;
        video_rtp_rtx.congestdelay_timer_thd = 100;
        video_rtp_rtx.congest_thd = 1000;
        video_rtp_rtx.congest_timer_thd = 200;
        video_rtp_rtx.rtprtx_max_trans_time = 40;

        video_rtp_rtx.congAck = 1;
        video_rtp_rtx.congest_rr_interval = 1;
        video_rtp_rtx.congest_rtp_lost_num = 25;

        ch->SetVideoRtpRtxParam(video_rtp_rtx);
    }

	videoChannelMap.insert(MSP_RES_VC::value_type(resID, ch));
	auto vit = voiceChannelMap.find(resID);
	if (vit != voiceChannelMap.end()) {
		MspAudioChannel ach = vit->second->audioChannel;
		ach->closeRtpCheck();
	}
	return ret;
}

int MspServiceMedia::DeleteVideoChannel(Json::Value &param, Json::Value &rsp)
{
    boost::mutex::scoped_lock guard(mutexRes);
    MSP_LOG_ENTER;
	INT32 resID = param["resID"].asInt();
	rsp["resID"] = param["resID"];

    auto chIt = videoChannelMap.find(resID);
    if (chIt == videoChannelMap.end()) {
        MSP_LOG_WARNING << "video channel: " << resID << " not exist";
        return MSP_ERR_RESOURCE_NOT_EXIST;
    }
    if (!param["winReserve"].empty() && param["winReserve"].asBool())
    {
        videoChannelMap.erase(chIt);
        return MSP_SUCCESS;
    }
	
	m_Hwnd2WindowInfoMapLock.lock();
	std::map<int, VideoWindowInfo>::iterator itwinMap = m_Hwnd2WindowInfoMap.find((int)resID);
	if (itwinMap != m_Hwnd2WindowInfoMap.end()) {
		m_Hwnd2WindowInfoMap.erase(itwinMap);
	}
	m_Hwnd2WindowInfoMapLock.unlock();
	bool bNeedPostCloseMessage = true;
	CLOSEMSG* pCloseMSG = new CLOSEMSG();
	INT32 iUserWindowId = 0;
	if (!param["userWindowId"].empty()) {
		bNeedPostCloseMessage = false;
		iUserWindowId = param["userWindowId"].asInt();
		if (!param["isNeedDestroyWindow"].empty() && true == param["isNeedDestroyWindow"].asBool()) { // 用户需要关闭用户自创视频窗口
			pCloseMSG->cmd = 20480;
			pCloseMSG->sessionId = id;
			pCloseMSG->userWindowId = iUserWindowId;
			pCloseMSG->windowHandle = -111;
			MSP_LOG_INFO << "[DeleteVideoChannel] CreateThread to release user window, cid:" << resID << ", iUserWindowId:" << iUserWindowId;
		}
		else { // 用户自创视频窗口上的业务结束
			pCloseMSG->cmd = 196618; // StopUseUserWindow: 更新用户自创视频窗上绑定的cid为userWindowId
			pCloseMSG->sessionId = id;
			pCloseMSG->userWindowId = iUserWindowId;
			pCloseMSG->windowHandle = -111;
			MSP_LOG_INFO << "[DeleteVideoChannel] update winhandle and userWindowId binding, cid:" << resID << ", iUserWindowId:" << iUserWindowId;
		}
		//CreateThread(NULL, 0, SendCloseMsgThread, pCloseMSG, 0, NULL);
		boost::thread wsThread([&](void* obj) {
			SendCloseMsgThread(obj);
			}, pCloseMSG);
		wsThread.detach();
	}
	std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.begin();
	while (itMap != m_UserWindowId2CidMap.end()) {
		if (itMap->second == (int)resID) {
			m_UserWindowId2CidMap.erase(itMap);
			break;
		}
		itMap++;
	}

    MspVideoProjector *videoProjector = dynamic_cast<MspVideoProjector *> (chIt->second->GetVideoRender64());	
	if (videoProjector != NULL) {
		if (true == videoProjector->IsCreateVideoChannelCid(resID)) { // 主监控业务关闭
			chIt->second->TeardownVideo();
			// 清除videoChannelMap中复制videoChannel的缓存
			auto itVideoChMap = videoChannelMap.begin();
			while (itVideoChMap != videoChannelMap.end()) {
				if (chIt->first != itVideoChMap->first && chIt->second == itVideoChMap->second) {
					MSP_LOG_INFO << "[DeleteVideoChannel] othersDeleteMspWindow cid:" << itVideoChMap->first;
					// AppContext_T.GetVideoWindowMgr()->othersDeleteMspWindow(itVideoChMap->first);
					videoChannelMap.erase(itVideoChMap++);
					continue;
				}
				itVideoChMap++;
			}
		} else { // 重复视频监控业务挂断
			MSP_LOG_INFO << "cid(" << resID << ") not create origin video channel";
			VideoRenderPlayer* pVideoRenderPlayer = VideoRenderPlayerManager_T.getVideoRenderPlayer(resID);
			if (NULL != pVideoRenderPlayer && videoProjector->UninstallVideoRenderPlayer(resID, pVideoRenderPlayer)) {
				MSP_LOG_INFO << "cid(" << resID << ") uninstall video render Player";
			} else {
				MSP_LOG_ERROR << "cid(" << resID << ") uninstall video render player failure !";
			}
		}
	} else {
		chIt->second->TeardownVideo();
	}
	delete chIt->second;
	videoChannelMap.erase(chIt);
	if (true == bNeedPostCloseMessage) {
		MSP_LOG_INFO << "[DeleteVideoChannel] othersDeleteMspWindow cid:" << resID;
		// AppContext_T.GetVideoWindowMgr()->othersDeleteMspWindow(resID);
	}
    MSP_LOG_EXIT;
	return MSP_SUCCESS;
}

int MspServiceMedia::MspGetAudioVolume(Json::Value &param, Json::Value &rsp) {
	INT64 resID = param["resID"].asInt64();
	rsp["resID"] = param["resID"];
	MSP_LOG_INFO << "get Audio Gain: resID: " << resID << "";
	if (resID == -1) {
		Json::Value defValue;
		defValue["resID"] = param["resID"];
		defValue["number"] = "";
		defValue["default"] = globalVolume;
		rsp["AudioVolume"].append(defValue);
		MSP_LOG_WARNING << "voice channel:AudioVolume " << globalVolume << "";
        MSP_RES_AC::iterator voiceIt;
        for (voiceIt = voiceChannelMap.begin(); voiceIt != voiceChannelMap.end(); ++voiceIt) {
			Json::Value tempJson;
			tempJson["resID"] = voiceIt->first;
			auto audioStruct = voiceIt->second;
            MspAudioChannel chs = audioStruct->audioChannel;
			tempJson["number"] = (audioStruct->callNumber);
			float tempVolume = log10(chs->GetPlaybackGainDB()) * 10;
			
			MSP_LOG_INFO << "GetAudioVolume" << tempVolume;

			if (tempVolume < -20) {
				tempVolume = -20;
			}
			if (tempVolume > 20) {
				tempVolume = 20;
			}

			int realVolume = (int)((tempVolume + 20) * 2.5);
			tempJson["Volume"] = realVolume;
			rsp["AudioVolume"].append(tempJson);
        }
		return MSP_SUCCESS;
	}

	auto it = voiceChannelMap.find(resID);
	if (it == voiceChannelMap.end()) {
		MSP_LOG_WARNING << "getAudioGain: voice channel: " << resID << " not exist";
		return MSP_ERR_RESOURCE_NOT_EXIST;
	}
	Json::Value outVolume;
	outVolume["resID"] = param["resID"];
	auto audioStruct = it->second;
	MSP_LOG_WARNING << "callNumber" << audioStruct->callNumber << "";
	outVolume["number"] = audioStruct->callNumber;
	MspAudioChannel ch = audioStruct->audioChannel;
	float tempVolume = log10(ch->GetPlaybackGainDB())*10;
	MSP_LOG_INFO << "GetAudioVolume" << tempVolume;

	if (tempVolume < -20) {
		tempVolume = -20;
	}
	if (tempVolume > 20) {
		tempVolume = 20;
	}
	int realVolume = (int)((tempVolume + 20) * 2.5);
	outVolume["Volume"] = realVolume;
	rsp["AudioVolume"] = outVolume;
	return MSP_SUCCESS;
}


int MspServiceMedia::MspSetAudioVolume(Json::Value &param, Json::Value &rsp) {
	INT64 resID = param["resID"].asInt64();
    rsp["resID"] = param["resID"];
	int newVolume = 0;
	if (!param["newVolume"].empty())
	{
		newVolume = param["newVolume"].asInt();
	}
	else {
		return MSP_ERR_INVALID_PARAM;
	}

	MSP_LOG_INFO << "set Audio Volume: resID: " << resID << " newGain:"<< newVolume;

	if (newVolume < 0) {
		newVolume = 0;
	}

	if (newVolume > 100) {
		newVolume = 100;
	}
	rsp["newVolume"] = newVolume;
	auto totalVolume = (float)((newVolume / 2.5) - 20);
	if (resID == -1) {
		// 將所有的音量全部設置,設置成全局變量，為後面的音量設置
		for (auto audioIt = voiceChannelMap.begin(); audioIt != voiceChannelMap.end(); ++audioIt) {
			auto audioStruct = audioIt->second;
			MspAudioChannel ch = audioStruct->audioChannel;

			ch->SetPlaybackGainDB(totalVolume);
		}
		globalVolume = newVolume;
		return MSP_SUCCESS;
	}

	auto it = voiceChannelMap.find(resID);
	if (it == voiceChannelMap.end()) {
		MSP_LOG_WARNING << "voice channel: " << resID << " not exist";
		return MSP_ERR_RESOURCE_NOT_EXIST;
	}
	auto audioStruct = it ->second;
	MspAudioChannel ch = audioStruct->audioChannel;

	ch->SetPlaybackGainDB(totalVolume);

	return MSP_SUCCESS;

}

int MspServiceMedia::MspAssignSoundCard(Json::Value &param, Json::Value &rsp) {

	DeviceInfo deviceInfo;

	INT64 resID = param["resID"].asInt64();
    rsp["resID"] = param["resID"];

	string number = param["number"].asCString();
	rsp["number"] = param["number"];

	if (param["mediaInfo"]["outputDev"].type() != Json::nullValue) {
		deviceInfo.outputDevInfo  = param["mediaInfo"]["outputDev"].asCString();
		rsp["mediaInfo"]["outputDev"] = param["mediaInfo"]["outputDev"];
	}

	if (param["mediaInfo"]["inputDev"] != Json::nullValue) {
		deviceInfo.inputDevInfo = param["mediaInfo"]["inputDev"].asCString();
		rsp["mediaInfo"]["inputDev"] = param["mediaInfo"]["inputDev"];
	}
    MSP_LOG_INFO << "Assign SoundCard: resID: " << resID << " ,number:"<< number <<",outputDev:"<< deviceInfo.outputDevInfo <<",inputDev:"<< deviceInfo.inputDevInfo;

    // 这里是要将number，input，output都要放到一个集合里面，output和input必须有一个
    // 这个需要判断一下传进来的声卡名称的正确性。


	if (deviceInfo.inputDevInfo.empty() && deviceInfo.outputDevInfo.empty()) {
		return MSP_ERR_INVALID_PARAM;
	}

    // 把之前的list中存的声卡信息给清空,重新获取保存
	CopyCardInfoToList();

	if (!deviceInfo.outputDevInfo.empty()) {

		bool isOuputExist = false;
		OUTPUT_LIST::iterator outIt;
		for (outIt = output_list.begin(); outIt != output_list.end(); ++outIt) {
			if (strncmp(*outIt, deviceInfo.outputDevInfo.c_str(), MEDIA_SDK_MAX_DEV_NAME) == 0) {
				isOuputExist = true;
				break;
			}
		}
		if (!isOuputExist) {
			return MSP_ERR_INVALID_PARAM;
		}
	}

	if(!deviceInfo.inputDevInfo.empty()){

		bool isInputExist = false;
		INPUT_LIST::iterator inIt;
		for (inIt = input_list.begin(); inIt != input_list.end(); ++inIt) {
			if (strncmp(*inIt, deviceInfo.inputDevInfo.c_str(), MEDIA_SDK_MAX_DEV_NAME) == 0) {
				isInputExist = true;
				break;
			}
		}
		if (!isInputExist) {
			return MSP_ERR_INVALID_PARAM;
		}
	}

	if (resID == -1) {
		if (number.size() == 0 ) {
			return MSP_ERR_INVALID_PARAM;
		}

		soundDeviceMap[number]=deviceInfo;
		MSP_LOG_INFO << "MspAssignSoundCard deviceList speaker=" << deviceInfo.outputDevInfo << ", mic=" << deviceInfo.inputDevInfo << ", soundCardMap " << soundDeviceMap.size();

		return MSP_SUCCESS;
	}

	MSP_RES_AC::iterator it = voiceChannelMap.find(resID);
	if (it == voiceChannelMap.end()) {
		MSP_LOG_WARNING << "voice channel: " << resID << " not exist";
		return MSP_ERR_RESOURCE_NOT_EXIST;
	}
	auto audioStruct = it->second;
	MspAudioChannel ch = audioStruct->audioChannel;
	if (!deviceInfo.outputDevInfo.empty()) {
		bool isChangeSpeaker = ch->ChangeSpeaker(deviceInfo.outputDevInfo.c_str());
		MSP_LOG_INFO << "707 isChangeSpeaker:" << isChangeSpeaker;
	}
	if (!deviceInfo.inputDevInfo.empty()) {
		bool isChangeMic = ch->ChangeMic(deviceInfo.inputDevInfo.c_str());
		MSP_LOG_INFO << "711 isChangeMic:" << isChangeMic;
	}

	return MSP_SUCCESS;
}

int MspServiceMedia::MspQuerySoundDevice(Json::Value &param, Json::Value &rsp) {

	rsp["assignList"].append(Json::nullValue);
	rsp["assignList"].clear();

	for (auto it = soundDeviceMap.begin(); it != soundDeviceMap.end(); ++it) {

		Json::Value sounds;
		sounds["number"] = Json::Value(it->first);
		auto info = it->second;
		sounds["mediaInfo"]["outputDev"].append(Json::Value(info.outputDevInfo));
		sounds["mediaInfo"]["inputDev"].append(Json::Value(info.inputDevInfo));
		rsp["assignList"].append(sounds);
	}
	return MSP_SUCCESS;
}

int MspServiceMedia::MspDialAgain(Json::Value &param, Json::Value &rsp) {
    rsp["resID"] = param["resID"];
    rsp["functionCode"] = param["functionCode"];
    if (param["functionCode"].empty()) {
        MSP_LOG_ERROR << "Find no functionCode in param";
        return MSP_ERR_INVALID_PARAM;
    }
    if (param["resID"].empty()) {
        MSP_LOG_ERROR << "Find no resID in param";

        return MSP_ERR_INVALID_PARAM;
    }

    std::string functionCode = param["functionCode"].asCString();
    if (functionCode.empty()) {
        MSP_LOG_ERROR << "Empty functionCode ";

        return MSP_ERR_INVALID_PARAM;
    }
    INT64 resId = param["resID"].asInt64();
    auto it = voiceChannelMap.find(resId);
    if (it == voiceChannelMap.end()) {
        MSP_LOG_ERROR << "Find no channel matched resId " << resId;

        return MSP_ERR_RESOURCE_NOT_EXIST;
    }
    auto audioStruct = it->second;
	auto channel = audioStruct->audioChannel;
    if (NULL == channel) {
        MSP_LOG_ERROR << "Channel is null pointer with resId " << resId;

        return MSP_ERR_RESOURCE_NOT_EXIST;
    }

    // 2019/06/27 据许钢召 WX223178
    // 1. 入参就是字符 2.同步调用 3.返回值都是0无需处理，对于调用方而言不存在异常和失败

    // 2019/07/02 从现象来看media_sdk处理有问题，一次只接受一个字符
	char c = functionCode[0];
    if ((c < '0' || c > '9') && c != '#' && c != '*') {
        return MSP_ERR_INVALID_PARAM;
    }

	int dtmfRes = channel->Send_DTMF(c);
	MSP_LOG_INFO << "Call Send_DTMF result " << dtmfRes;
	if (dtmfRes != 0) {
		return MSP_DEFAULT_ERROR;
	}

    return MSP_SUCCESS;
}

int MspServiceMedia::ReleaseAllChannel(Json::Value &param, Json::Value &rsp) {

    boost::mutex::scoped_lock guard(mutexRes);

	MSP_LOG_INFO << "ReleaseAllChannel" << " start";

	MSP_RES_AC::iterator voiceIt;

	for (voiceIt = voiceChannelMap.begin() ; voiceIt != voiceChannelMap.end(); ++voiceIt) {
		MSP_LOG_INFO << "voiceIt.first = " << voiceIt->first;
		MspAudioChannel ch = voiceIt->second->audioChannel;
		ch->TeardownAudio();
		voiceChannelMap.erase(voiceIt);
        delete ch;
	}

	MSP_LOG_INFO << "ReleaseAllChannel videoChannelMap.size =" << videoChannelMap.size() << "";

	MSP_RES_VC::iterator videoIt;
	for (videoIt = videoChannelMap.begin(); videoIt != videoChannelMap.end(); ++videoIt) {
		MspVideoChannel ch = videoIt->second;
		MspVideoProjector* videoProjector = dynamic_cast<MspVideoProjector*> (videoIt->second->GetVideoRender64());
		if (NULL != videoProjector) {
			if(true == videoProjector->IsCreateVideoChannelCid(videoIt->first)) { // 主监控业务关闭时才关闭媒体流
				ch->TeardownVideo();
				delete ch;
				// 清除videoChannelMap中复制videoChannel的缓存
				auto itVideoChMap = videoChannelMap.begin();
				while (itVideoChMap != videoChannelMap.end()) {
					if (videoIt->first != itVideoChMap->first && videoIt->second == itVideoChMap->second) {
						MSP_LOG_INFO << "delete copy videoChannel from videoChannelMap, copy_cid:" << itVideoChMap->first;
						videoChannelMap.erase(itVideoChMap++);
						continue;
					}
					itVideoChMap++;
				}
			} else { // 重复视频监控业务挂断
				MSP_LOG_INFO << "cid(" << videoIt->first << ") not create origin video channel";
				VideoRenderPlayer* pVideoRenderPlayer = VideoRenderPlayerManager_T.getVideoRenderPlayer(videoIt->first);
				if (NULL != pVideoRenderPlayer && videoProjector->UninstallVideoRenderPlayer(videoIt->first, pVideoRenderPlayer)) {
					MSP_LOG_INFO << "cid(" << videoIt->first << ") uninstall video render Player";
				}
				else {
					MSP_LOG_ERROR << "cid(" << videoIt->first << ") uninstall video render player failure !";
				}
			}
		} else {
			ch->TeardownVideo();
			delete ch;
		}
		videoChannelMap.erase(videoIt);
	}

	m_UserWindowId2CidMap.clear();
	CLOSEMSG* pCloseMSG = new CLOSEMSG();
	pCloseMSG->cmd = 20480; // 销毁所有自创视频窗
	pCloseMSG->sessionId = id;
	pCloseMSG->userWindowId = -1;
	pCloseMSG->windowHandle = 0;
	//CreateThread(NULL, 0, SendCloseMsgThread, pCloseMSG, 0, NULL);
	boost::thread wsThread([&](void* obj) {
		SendCloseMsgThread(obj);
		}, pCloseMSG);
	wsThread.detach();
	asyncSendIsRuning = false; // 结束 发送透传媒体流 线程
	// AppContext_T.GetVideoWindowMgr()->othersDeleteMspWindow(-1);
	WsManager::getInstance()->DeleteAllYuvListener();
	MSP_LOG_INFO << "ReleaseAllChannel end";
	return MSP_SUCCESS;
}

int MspServiceMedia::ShowWindowOnTop(Json::Value &param, Json::Value &rsp)
{
	MSP_LOG_INFO << "invalid ShowWindowOnTop";
	return MSP_SUCCESS;
}

int MspServiceMedia::Snapshot(Json::Value &param, Json::Value &rsp)
{
	MSP_LOG_INFO << "Snapshot";

	rsp["cid"] = param["cid"];
	rsp["SnapshotPath"] = param["SnapshotPath"];
	rsp["SnapshotFormat"] = param["SnapshotFormat"]; //jpg bmp

	INT64 cid = param["cid"].asInt64();
	std::string snapshotPath = param["SnapshotPath"].asString();
	std::string snapshotFormat = param["SnapshotFormat"].asString();
	MSP_LOG_INFO << "MspServiceMedia::Snapshot SnapshotPath:" << snapshotPath << ", snapshotFormat:" << snapshotFormat;

	VideoRenderPlayer* videoRender = VideoRenderPlayerManager_T.getVideoRenderPlayer(cid);
	if (videoRender == NULL) {
		MSP_LOG_ERROR << "videoRender is NULL";
		return MSP_ERR_RESOURCE_EXIST;
	}

	MSP_LOG_INFO << "MspServiceMedia::Snapshot start+++++++++++++++";
	return 0;
	//return videoRender->snapshot(snapshotPath, snapshotFormat);//aaron_modify
}

VoiceChannelMS2* MspServiceMedia::GetVoiceChannel(int cid)
{
	auto it = voiceChannelMap.find(cid);
	if (it == voiceChannelMap.end()) {
		MSP_LOG_ERROR << "Find no channel matched cid " << cid;

		return NULL;
	}

	auto audioStruct = it->second;
	auto channel = audioStruct->audioChannel;
	if (NULL == channel) {
		MSP_LOG_ERROR << "Channel is null pointer with cid " << cid;

		return NULL;
	}

	return channel;
}

VideoChannelMS2* MspServiceMedia::GetVideoChannel(int cid)
{
	auto it = videoChannelMap.find(cid);

	if (it == videoChannelMap.end()) {
		MSP_LOG_WARNING << "GetVideoChannel Find no channel matched cid " << cid;
		return NULL;
	}
	auto videoChanel = it->second;
	if (NULL == videoChanel) {
		MSP_LOG_ERROR << "Channel is null pointer with cid " << cid;

		return NULL;
	}
	return videoChanel;
}

int MspServiceMedia::GetVideoBitrate(Json::Value& param, Json::Value& rsp)
{
	MSP_LOG_INFO << "GetVideoBitrate";
	rsp["cid"] = param["cid"];
	INT64 cid = param["cid"].asInt64();

	auto it = videoChannelMap.find(cid);

	if (it == videoChannelMap.end()) {
		MSP_LOG_WARNING << "[GetVideoBitrate] Find no channel matched cid " << cid;
		return NULL;
	}

	auto videoChanel = it->second;
	if (NULL == videoChanel) {
		MSP_LOG_ERROR << "[GetVideoBitrate] Channel is null pointer with cid " << cid;
		return NULL;
	}
	float fBitRate = videoChanel->GetVideoBitrate();
	INT64 iBitRate = (INT64)fBitRate;
	rsp["BitRate"] = iBitRate;
	int iPlayVideoType = videoChanel->GetVidePalyload();
	rsp["VideoType"] = iPlayVideoType;
	return MSP_SUCCESS;
}

int MspServiceMedia::SetVideoFmtType(Json::Value& param, Json::Value& rsp)
{
	boost::mutex::scoped_lock guard(mutexRes);
	if (param["resID"].empty()) {
		MSP_LOG_INFO << "SetVideoFmtType param[\"resID\"] is empty.";
		return MSP_ERR_CODE_NULL_PTR;
	}
	if (param["width"].empty()) {
		MSP_LOG_INFO << "SetVideoFmtType param[\"width\"] is empty.";
		return MSP_ERR_CODE_NULL_PTR;
	}
	if (param["height"].empty()) {
		MSP_LOG_INFO << "SetVideoFmtType param[\"height\"] is empty.";
		return MSP_ERR_CODE_NULL_PTR;
	}
	INT64 resID = param["resID"].asInt64();
	INT32 iWidth = param["width"].asInt();
	INT32 iHeight = param["height"].asInt();
	rsp["resID"] = param["resID"];
	VideoRenderPlayer* videoRender = VideoRenderPlayerManager_T.getVideoRenderPlayer(resID);
	std::string fmtType = "TIN"; //֧ 支持 CIF QCIF D1 720P 1080P
	if (videoRender != NULL && WSSFLOW_MODE_TYPE == videoRender->getPlayerType()) {
		((PushflowRenderPlayer*)videoRender)->setFmtType(fmtType, iWidth, iHeight);
	}
	rsp["resID"] = param["resID"];

	return MSP_SUCCESS;
}

bool MspServiceMedia::GetCid(Json::Value& root)
{
	INT32 iUserWindowId = 0;
	INT32 cid = 0;
	if (root["param"]["resID"].empty() && root["param"]["cid"].empty()) { // 如果使用userWindowId调用接口，先转换为cid
		if (root["param"]["userWindowId"].empty()) {
			MSP_LOG_WARNING << "[GetCid] failure, userWindowId and resID both null.";
			return false;
		}
		iUserWindowId = root["param"]["userWindowId"].asInt();
		std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.find(iUserWindowId);
		if (itMap != m_UserWindowId2CidMap.end()) {
			cid = itMap->second;
			MSP_LOG_INFO << "[GetCid] success, userWindowId:" << iUserWindowId << " get cid:" << cid;
			root["param"]["resID"] = cid;
			root["param"]["cid"] = cid;
			root["param"].removeMember("userWindowId"); // 因为media模块没有单独传userWindowId的接口
		}
		else {
			MSP_LOG_ERROR << "[GetCid] failure, input userWindowId:" << iUserWindowId << " not find the cid.";
		}
	}
	else if (!root["param"]["resID"].empty()) {
		iUserWindowId = root["param"]["resID"].asInt();
		if (2000000001 <= iUserWindowId) {
			std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.find(iUserWindowId);
			if (itMap != m_UserWindowId2CidMap.end()) {
				cid = itMap->second;
				root["param"]["resID"] = cid;
				MSP_LOG_INFO << "[GetCid] success, input resID is userWindowId:" << iUserWindowId << " get cid:" << cid;
			}
		}
	}
	else if (!root["param"]["cid"].empty()) {
		iUserWindowId = root["param"]["cid"].asInt();
		if (2000000001 <= iUserWindowId) {
			std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.find(iUserWindowId);
			if (itMap != m_UserWindowId2CidMap.end()) {
				cid = itMap->second;
				root["param"]["cid"] = cid;
				MSP_LOG_INFO << "[GetCid] success, input cid is userWindowId:" << iUserWindowId << " get cid:" << cid;
			}
		}
	}
	return true;
}

int MspServiceMedia::CopyVideoChannel(Json::Value& param, Json::Value& rsp)
{
	boost::mutex::scoped_lock guard(mutexRes);
	INT64 resID = 0;
	INT32 iWidth = param["mediaInfo"]["width"].asInt();
	INT32 iHeight = param["mediaInfo"]["height"].asInt();
    int videoResizeMode = param["mediaInfo"]["videoResizeMode"].asInt();
    MSP_LOG_INFO << "-------------  CopyVideoChannel videoResizeMode:" << videoResizeMode;
	bool bVideoConfLocalWindow = true;
	int ret = 0;
	long long user = 0;
	long long peerUser = 0;
	INT32 iUserWindowId = 0;

	if (param["mediaInfo"].isMember("user")) {
		user = stringToLL(param["mediaInfo"]["user"].asString());
	}
	if (param["mediaInfo"].isMember("peerUser")) {
		peerUser = stringToLL(param["mediaInfo"]["peerUser"].asString());
	}
	if (param["mediaInfo"].isMember("videoConfLocalWindow")) {
		bVideoConfLocalWindow = param["mediaInfo"]["videoConfLocalWindow"].asBool();
	}
	if (!param["mediaInfo"]["userWindowId"].empty()) {
		iUserWindowId = param["mediaInfo"]["userWindowId"].asInt();
	}
	if (!param["resID"].empty()) {
		resID = param["resID"].asInt();
	}

	MSP_LOG_INFO << "[CopyVideoChannel] resID:" << resID << ", user:" << user << ", peerUser:" << peerUser << ", userWindowId:" << iUserWindowId << ", videoConfLocalWindow:" << bVideoConfLocalWindow;

	int iMode = WINDOW_MODE_TYPE;
	if (param["mediaInfo"].isMember("mode")) {
		std::string modeValue = param["mediaInfo"]["mode"].asString();
		if (modeValue == std::string("wssflow")) {
			iMode = WSSFLOW_MODE_TYPE;
		}
		else if (modeValue == std::string("window")) {
			iMode = WINDOW_MODE_TYPE;
		}
	}
	MSP_LOG_INFO << "[CopyVideoChannel] not support. resID:" << resID;
	return MSP_ERR_RESOURCE_EXIST;
	rsp["resID"] = param["resID"];
	bool recvOnly = true;


	auto itMap = videoChannelMap.begin();
	MspVideoChannel pExistVideoChannel = NULL;
	while (itMap != videoChannelMap.end()) {
		long long eUser, ePeerUser;
		pExistVideoChannel = itMap->second;
		pExistVideoChannel->GetUser(eUser,ePeerUser);
		if (ePeerUser == peerUser && eUser == user) {
			videoChannelMap.insert(MSP_RES_VC::value_type(resID, pExistVideoChannel));
			MSP_LOG_INFO << "[CopyVideoChannel] VideoChannelMS2 already exist, cid:" << resID << ", oldcid:" << itMap->first;
			break;
		}
		pExistVideoChannel = NULL;
		itMap++;
	}
	if (NULL == pExistVideoChannel) {
		MSP_LOG_WARNING << "[CopyVideoChannel] VideoChannelMS2 not exist, cid:" << resID ;
		return MSP_ERR_RESOURCE_EXIST;
	}


	INT64 windHandle = NULL;
	windHandle = param["winHandle"].asInt64();
	VideoRenderPlayer* pVideoRenderPlayer = VideoRenderPlayerManager_T.getVideoRenderPlayer(resID);
	std::string fmt = "CIF"; //֧ 支持 CIF QCIF D1 720P 1080P
	if (!param["mediaInfo"]["fmt"].empty())
	{
		fmt = param["mediaInfo"]["fmt"].asCString();
	}
	if (NULL == pVideoRenderPlayer) {
		pVideoRenderPlayer = VideoRenderPlayerManager::CreateVideoRenderPlayer(iMode, resID, user, peerUser);
		pVideoRenderPlayer->setVideoResizeMode(videoResizeMode);
		VideoRenderPlayerManager_T.addVideoRenderPlayer(resID, pVideoRenderPlayer);
		MSP_LOG_INFO << "Create new VideoRenderPlayer, cid:" << resID;
	}
	else {
		MSP_LOG_INFO << "get exist VideoRenderPlayer, cid:" << resID;
	}
	MspVideoProjector* videoRender = dynamic_cast<MspVideoProjector*> (pExistVideoChannel->GetVideoRender64());
	if (videoRender != NULL)
	{
		if (WSSFLOW_MODE_TYPE == iMode) {
			std::string fmtType = param["mediaInfo"]["fmtType"].asString();
			MSP_LOG_INFO << "setFmtType=" << fmtType;
			((PushflowRenderPlayer*)pVideoRenderPlayer)->setFmtType(fmtType, iWidth, iHeight);
		}
		// else if (WINDOW_MODE_TYPE == iMode) {
		// 	((QtWindowRenderPlayer*)pVideoRenderPlayer)->CreatePlayDrive((HWND)windHandle, bVideoConfLocalWindow);
		// }
		pVideoRenderPlayer->setShowVideoConfLocalWindowFlag(bVideoConfLocalWindow);
		// 给resID业务的放映机安装播放器
		videoRender->InstallVideoRenderPlayer(resID, pVideoRenderPlayer);
		pVideoRenderPlayer->startPlay();
	}
	else {
		MSP_LOG_ERROR << "not find MspVideoProjector object of cid:" << resID;
		return MSP_ERR_INVALID_FILE_NOT_EXIST;
	}

	if (0 != iUserWindowId) { // 使用 用户视频窗口,创建userWindowId和cid关系，后面如果使用userWindowId可转换为cid
		iUserWindowId = param["mediaInfo"]["userWindowId"].asInt();
		std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.find(iUserWindowId);
		if (itMap != m_UserWindowId2CidMap.end()) {
			MSP_LOG_INFO << "[CreateVideoChannel] update cid, userWindowId:" << iUserWindowId << ", oldcid:" << itMap->second << " to newcid:" << resID;
			itMap->second = resID;
		}
		else {
			MSP_LOG_INFO << "[CreateVideoChannel] m_UserWindowId2CidMap insert userWindowId:" << iUserWindowId << ", resID:" << resID;
			m_UserWindowId2CidMap.insert(std::map<int, int>::value_type(iUserWindowId, resID));
		}
	}
	return ret;
}


void createMediaInfoVector(MediaData *data, unsigned char *buffer)
{
	// 0-3 默认初始化为 0 result 4 字节

	// 4-7 为 rsp 4 字节
	for (int i = 0; i < 4; i++) {
		unsigned char ch = (655611 >> (8 * i)) & 0xFF;
		buffer[4 + i] = ch;
	}
	// 8-23 format 16 字节
	strcpy((char*)&buffer[8],data->format);

	// 24-27 len 4 字节
	for (int i = 0; i < 4; i++) {
		unsigned char ch = (data->len >> (8 * i)) & 0xFF;
		buffer[24 + i] = ch;
	}

	// 28-31 cid  4 字节
	for (int i = 0; i < 4; i++) {
		unsigned char ch = (data->cid >> (8 * i)) & 0xFF;
		buffer[28 + i] = ch;
	}

	// 32 之后 len 长度的 二进制流 数据 
	memcpy(&buffer[32], data->data, data->len);
}

void MspServiceMedia::noticyMediaDatatoUppe(MediaData *data)
{
	MSP_LOG_ERROR << "MspServiceMedia::noticyMediaDatatoUppe data len:" << data->len;
	if (data->len <= 0) {
		return;
	}
	unsigned char *buffer = (unsigned char*)calloc(1,data->len + 32);
	if (buffer != nullptr) {
		createMediaInfoVector(data, buffer);

		boost::mutex::scoped_lock guard(mutexMediaDataDeque);
		m_MediaDataDeque.push_back({ (data->len + 32), buffer });
	}
}

void MspServiceMedia::asyncSendMediaDataProcess()
{
	MSP_LOG_INFO << "MspServiceMedia::asyncSendMediaDataProcess Start" ;
	while (1) {
		int count = WsManager::getInstance()->getHasSendingMeidaPacketsCount(17803);
		if (count == 0) {
			boost::mutex::scoped_lock guard(mutexMediaDataDeque);
			if (!m_MediaDataDeque.empty()) {
				auto jsonMsg = m_MediaDataDeque.front();
				WsManager::getInstance()->asyncSend(17803, jsonMsg.first, jsonMsg.second);
			}
		}
		Sleep(10);
		if (!asyncSendIsRuning) {
			{
				clearMediaDataDeque();
			}
			MSP_LOG_INFO << "MspServiceMedia::asyncSendMediaDataProcess End";
			break;
		}
	}
}

void MspServiceMedia::popMediaDataDequeFront()
{
	boost::mutex::scoped_lock guard(mutexMediaDataDeque);
	if (!m_MediaDataDeque.empty()) {
		auto& frontElement = m_MediaDataDeque.front();

		// 释放 uint8_t* 指向的内存
		if (frontElement.second != nullptr) {
			free(frontElement.second);  // 释放动态分配的内存
			frontElement.second = nullptr; // 避免悬挂指针
		}

		// 移除队列中的第一个元素
		m_MediaDataDeque.pop_front();
	}
}

void MspServiceMedia::clearMediaDataDeque()
{
	boost::mutex::scoped_lock guard(mutexMediaDataDeque);
	for (auto& item : m_MediaDataDeque) {
		delete[] item.second;  // 释放 uint8_t* 指向的内存
	}
	m_MediaDataDeque.clear();
}

int MspServiceMedia::SetMediaMode(Json::Value& param, Json::Value& rsp)
{
	if (!param.isMember("cid") || !param.isMember("type") || !param.isMember("switch")) {
		return MSP_ERR_INVALID_PARAM;
	}
    int64_t resID = param["cid"].asInt();
    int64_t type = param["type"].asInt();
    int64_t switch_int = param["switch"].asInt();
	if (switch_int < 0 || switch_int > 1) {
        rsp["result"] = MSP_DEFAULT_ERROR;
        return MSP_ERR_INVALID_PARAM;
    }
	MediaDataParam dataParam;
	dataParam.cid = resID;
	dataParam.id = id;
	dataParam.media_data_switch = switch_int;
    switch (type) {
        case 0: {
            auto iter = voiceChannelMap.find(resID);
            if (iter == voiceChannelMap.end()) {
                MSP_LOG_WARNING << "SetMediaMode, can't find cid: " << resID;
                rsp["result"] = MSP_DEFAULT_ERROR;
                return MSP_ERR_RESOURCE_NOT_EXIST;
            }
            iter->second->audioChannel->setMediaDataSwitch(dataParam);
            break;
        }
		case 1: {
			auto it = videoChannelMap.find(resID);
			if (it == videoChannelMap.end()) {
				MSP_LOG_WARNING << "SetMediaMode, can't find cid: " << resID;
				rsp["result"] = MSP_DEFAULT_ERROR;
				return MSP_ERR_RESOURCE_NOT_EXIST;
			}
			it->second->setMediaDataSwitch(dataParam);
			break;
		}
        case 2: {
			auto it = videoChannelMap.find(resID);
			if (it == videoChannelMap.end()) {
				MSP_LOG_WARNING << "SetMediaMode, can't find cid: " << resID;
				rsp["result"] = MSP_DEFAULT_ERROR;
				return MSP_ERR_RESOURCE_NOT_EXIST;
			}

			auto iter = voiceChannelMap.find(resID);
			if (iter == voiceChannelMap.end()) {
				MSP_LOG_WARNING << "SetMediaMode, can't find cid: " << resID;
				rsp["result"] = MSP_DEFAULT_ERROR;
				return MSP_ERR_RESOURCE_NOT_EXIST;
			}
			it->second->setMediaDataSwitch(dataParam);
			iter->second->audioChannel->setMediaDataSwitch(dataParam);  
            break;
        }
        default: {
            rsp["result"] = MSP_DEFAULT_ERROR;
			return MSP_ERR_INVALID_PARAM;
        }
    }
	if (!asyncSendIsRuning) {
		boost::thread wsThread(MspServiceMedia::asyncSendMediaDataProcess);
		wsThread.detach();
		asyncSendIsRuning = true;
	}
    
    rsp["result"] = MSP_SUCCESS;
	rsp["cid"] = (int)resID;
    rsp["switch"] = (int)switch_int;
	rsp["type"] = (int)type;
    return MSP_SUCCESS;
}

int MspServiceMedia::StartVideoRotate(Json::Value& param, Json::Value& rsp)
{
	int64_t cid = param["cid"].asInt();
	MSP_LOG_INFO << "StartVideoRotate, cid " << cid;
	std::string direction = param["direction"].asString();
	MSP_LOG_INFO << "StartVideoRotate, direction " << direction;
	auto it = videoChannelMap.find(cid);
	if (it == videoChannelMap.end()) {
		MSP_LOG_WARNING << "StartVideoRotate, can't find cid: " << cid;
		rsp["cid"] = (int)cid;
		rsp["result"] = MSP_ERR_RESOURCE_NOT_EXIST;
		return MSP_ERR_RESOURCE_NOT_EXIST;
	}
	int para = atoi(direction.c_str());
	MSP_LOG_INFO << "StartVideoRotate, para " << para;
	if (0 != it->second->VideoRorate(para)) {
		MSP_LOG_ERROR << "StartVideoRotate failed";
		rsp["cid"] = (int)cid;
		rsp["result"] = -1;
		return -1;
	}
	rsp["result"] = MSP_SUCCESS;
	rsp["cid"] = (int)cid;
	return MSP_SUCCESS;
}

int MspServiceMedia::QueryVideoInfo(Json::Value& param, Json::Value& rsp)
{
	std::string fmt;
	int VideoLossRate;
	int FrameRate;
	int VideoBitrate;
 
	int64_t cid = param["cid"].asInt();
	MSP_LOG_INFO << "QueryVideoInfo, cid " << cid;
	auto it = videoChannelMap.find(cid);
	if (it == videoChannelMap.end()) {
		MSP_LOG_WARNING << "QueryVideoInfo, can't find cid: " << cid;
		rsp["cid"] = Json::Value(static_cast<int>(cid));
		rsp["result"] = Json::Value(static_cast<int>(MSP_ERR_RESOURCE_NOT_EXIST));
		return MSP_ERR_RESOURCE_NOT_EXIST;
	}
	auto ch = it->second;
 
	fmt = ch->GetVideoFmt();
	VideoLossRate = ch->GetVideoLossrate();
	FrameRate = ch->GetVideoFramerate();
	VideoBitrate = ch->GetVideoBitrate();
	VideoBitrate = VideoBitrate / 1000;// kbps
 
	float fVideoLossRate = VideoLossRate;
	fVideoLossRate /= 100;
	std::stringstream ss;
	ss << std::fixed << std::setprecision(2) << fVideoLossRate;
 
	rsp["fmt"] = fmt;
	rsp["VideoLossRate"] = ss.str();
	rsp["FrameRate"] = Json::Value(static_cast<int>(FrameRate));
	rsp["VideoBitrate"] = Json::Value(static_cast<int>(VideoBitrate));
	rsp["result"] = Json::Value(static_cast<int>(MSP_SUCCESS));
	rsp["cid"] = Json::Value(static_cast<int>(cid));
	return MSP_SUCCESS;
}

// 调整mpv窗口大小和位置
int MspServiceMedia::ModifyNativeWindow(Json::Value & param, Json::Value & rsp)
{
	MSP_LOG_INFO << __FUNCTION__ << " entry.";
	int resID = 0;
	int w = 0, h = 0, x = 0, y = 0;

	if (param["cid"].empty()) {
		MSP_LOG_ERROR << "[ModifyNativeWindow] cid is empty";
		return MSP_ERR_INVALID_PARAM;
	}
	resID = param["cid"].asInt();

	if (param["x"].empty()) {
		MSP_LOG_ERROR << "ModifyNativeWindow failure, x is null";
		return MSP_ERR_INVALID_PARAM;
	}
	x = param["x"].asInt();

	if (param["y"].empty()) {
		MSP_LOG_ERROR << "ModifyNativeWindow failure, y is null";
		return MSP_ERR_INVALID_PARAM;
	}
	y = param["y"].asInt();

	if (param["width"].empty()) {
		MSP_LOG_ERROR << "ModifyNativeWindow failure, width is null";
		return MSP_ERR_INVALID_PARAM;
	}
	w = param["width"].asInt();

	if (param["height"].empty()) {
		MSP_LOG_ERROR << "ModifyNativeWindow failure, height is null";
		return MSP_ERR_INVALID_PARAM;
	}
	h = param["height"].asInt();
	
	std::string strValue = "";
	auto it = videoChannelMap.find(resID);
	if (it != videoChannelMap.end()) {
		strValue = std::to_string(x) + "," + std::to_string(y) + "," + std::to_string(w) + "," + std::to_string(h);
		it->second->call_mpv_interface(SET_WINDOW_POS_SIZE, strValue.c_str());
	}

	MSP_LOG_INFO << __FUNCTION__ << " leave.";
	return MSP_SUCCESS;
}

// 隐藏mpv窗口
int MspServiceMedia::HideVideoWindow(Json::Value & param, Json::Value & rsp)
{
	MSP_LOG_INFO << __FUNCTION__ << " entry.";
	//mpv_set_property_string(ctx, "video-unscaled", "yes/no");
	MSP_LOG_INFO << __FUNCTION__ << " leave.";
	return MSP_SUCCESS;
}

// 调用mpv接口
int MspServiceMedia::CallMpvInterface(Json::Value & param, Json::Value & rsp)
{
	MSP_LOG_INFO << __FUNCTION__ << " entry.";
	int cid = 0;
	int type = 0;
	std::string value = "";

	if (param["cid"].empty()) {
		MSP_LOG_ERROR << "[CallMpvInterface] cid is empty";
		return MSP_ERR_INVALID_PARAM;
	}
	cid = param["cid"].asInt();
	
	if (param["type"].empty()) {
		MSP_LOG_ERROR << "[CallMpvInterface] type is empty";
		return MSP_ERR_INVALID_PARAM;
	}
	type = param["type"].asInt();
	
	if (param["value"].empty()) {
		MSP_LOG_ERROR << "[CallMpvInterface] value is empty";
		return MSP_ERR_INVALID_PARAM;
	}
	value = param["value"].asString();
	
	MSP_LOG_INFO << " get cid: " << cid << ", type: " << type << ", value: " << value << ".";
	switch(type) {
		case MPV_Interface_Type::SCREENSHOT: // 截图
		{
			auto it = videoChannelMap.find(cid);
			if (it != videoChannelMap.end()) {
				it->second->call_mpv_interface(type);
			}
		}
		break;
		default:
			MSP_LOG_INFO << " type(" << type << ") not support.";
		break;
	}

	MSP_LOG_INFO << __FUNCTION__ << " leave.";
	return MSP_SUCCESS;
}

// 切换远端画面与本地画面（与x86版MspServiceMedia::SwitchWindow功能一致，JS侧cmd=65567传入业务cid字符串）
// ARM版VideoChannelMS2无ScaleSetPara/SwitchWindow/ScaleReinit缩放操作，切换状态由VideoRenderPlayer内部翻转并生效
int MspServiceMedia::SwitchWindow(Json::Value & param, Json::Value & rsp)
{
	MSP_LOG_INFO << "SwitchWindow entry.";
	// cid is passed as a string in the request param
	if (!param["cid"].isString())
	{
		MSP_LOG_WARNING << "SwitchWindow, invalid param, cid is not a string, session id:" << id;
		rsp["result"] = MSP_ERR_INVALID_PARAM;
		return MSP_ERR_INVALID_PARAM;
	}
	std::string strCid = param["cid"].asString();
	long long cid = atoll(strCid.c_str());
	if (cid <= 0)
	{
		MSP_LOG_WARNING << "SwitchWindow, invalid cid:" << strCid << ", session id:" << id;
		rsp["result"] = MSP_ERR_INVALID_PARAM;
		return MSP_ERR_INVALID_PARAM;
	}
	boost::mutex::scoped_lock guard(mutexRes);
	VideoRenderPlayer* pRenderPlayer = VideoRenderPlayerManager_T.getVideoRenderPlayer((int)cid);
	if (NULL == pRenderPlayer)
	{
		MSP_LOG_WARNING << "SwitchWindow, video render player not exist, cid:" << cid << ", session id:" << id;
		rsp["result"] = MSP_ERR_RESOURCE_NOT_EXIST;
		return MSP_ERR_RESOURCE_NOT_EXIST;
	}
	pRenderPlayer->switchWindow();
	MSP_LOG_INFO << "SwitchWindow success, cid:" << cid << ", session id:" << id;
	rsp["result"] = MSP_SUCCESS;
	return MSP_SUCCESS;
}