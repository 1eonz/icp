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
// #include "qtwindowplayer.h"
#include "render_player.h"
#include "common/semaphore.h"
#include "common/eSDK_Securec2.h"
#include <string>
#include <boost/beast/core/detail/base64.hpp>
#include <boost/archive/iterators/base64_from_binary.hpp>
#include <boost/archive/iterators/binary_from_base64.hpp>
#include <boost/archive/iterators/transform_width.hpp>

int globalVolume = 0;
int MspServiceMedia::m_bid = -1;
bool MspServiceMedia::asyncSendIsRuning = false;
std::deque<std::pair<int, uint8_t*>> MspServiceMedia::m_MediaDataDeque;
boost::mutex MspServiceMedia::mutexMediaDataDeque;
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
        {MEDIA_CMD_END, nullptr},
};

typedef struct _closeMsg {
	int cmd;
	int sessionId;
	int userWindowId;
	int windowHandle;
}CLOSEMSG;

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

//��ѯ������Ϣ�����浽�б���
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
	//�˴��ж�ͨ�������ѯ����������Ϣ�ͱ���������Ϣ�Ƿ�һ��,���Ƿ����¼�˵��,����Ӱ��ý��ͨ���Ľ���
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

	//����O����ȫ��׃�����µ����lͨ��Ҫ�yһ�O�óɸ�����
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

//Ӧ���ֺ�Ҫ��,�������һ��������˷�Ĳ���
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
    std::string fmt = "CIF";//֧��CIF QCIF D1 720P 1080P
    if (!param["mediaInfo"]["fmt"].empty())
    {
        fmt = param["mediaInfo"]["fmt"].asCString();
        ch->SetVideoFmt(fmt);
    }
	if (NULL == pVideoRenderPlayer) {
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
    ch->sendVideo_probePacket(ssrc, 5, 5000);
	//Ϊ��ӳ����װ������
	MspVideoProjector *videoRender = dynamic_cast<MspVideoProjector *> (ch->GetVideoRender64());
	if (videoRender != NULL)
	{
		videoRender->SetResourceID(user, peerUser);
		//���ò�����
		if (WSSFLOW_MODE_TYPE == iMode) {
			std::string fmtType = param["mediaInfo"]["fmtType"].asString();
			MSP_LOG_INFO << "setFmtType=" << fmtType;
			pVideoRenderPlayer->setShowVideoConfLocalWindowFlag(bVideoConfLocalWindow);
			((PushflowRenderPlayer*)pVideoRenderPlayer)->setFmtType(fmtType, iWidth, iHeight);
		}
		// else if (WINDOW_MODE_TYPE == iMode) {
		// 	((QtWindowRenderPlayer*)pVideoRenderPlayer)->CreatePlayDrive((HWND)windHandle, bVideoConfLocalWindow);
		// }
		pVideoRenderPlayer->startPlay();
		videoRender->InstallVideoRenderPlayer(resID, pVideoRenderPlayer);
	}
	else {
		MSP_LOG_ERROR << "not find MspVideoProjector object of cid:" << resID;
	}

	if (0 != iUserWindowId) {//ʹ�� �û���Ƶ����,����userWindowId��cid��ϵ���������ʹ��userWindowId��ת��Ϊcid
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
	bool bNeedPostCloseMessage = true;
	CLOSEMSG* pCloseMSG = new CLOSEMSG();
	INT32 iUserWindowId = 0;
	if (!param["userWindowId"].empty()) {
		bNeedPostCloseMessage = false;
		iUserWindowId = param["userWindowId"].asInt();
		if (!param["isNeedDestroyWindow"].empty() && true == param["isNeedDestroyWindow"].asBool()) {//�û���Ҫ�ر��û��Դ���Ƶ����
			pCloseMSG->cmd = 20480;
			pCloseMSG->sessionId = id;
			pCloseMSG->userWindowId = iUserWindowId;
			pCloseMSG->windowHandle = -111;
			MSP_LOG_INFO << "[DeleteVideoChannel] CreateThread to release user window, cid:" << resID << ", iUserWindowId:" << iUserWindowId;
		}
		else {//�û��Դ���Ƶ�����ϵ�ҵ�����
			pCloseMSG->cmd = 196618;//StopUseUserWindow: �����û��Դ���Ƶ���ϰ󶨵�cidΪuserWindowId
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
	if (videoProjector != NULL && true == videoProjector->IsCreateVideoChannelCid(resID)) {//�����ҵ��ر�ʱ�Źر�ý����
		chIt->second->TeardownVideo();
		//���videoChannelMap�и���videoChannel�Ļ���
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
		delete chIt->second;
	} else {//�ظ���Ƶ���ҵ��Ҷ�
		MSP_LOG_INFO << "cid(" << resID << ") not create origin video channel";
		VideoRenderPlayer* pVideoRenderPlayer = VideoRenderPlayerManager_T.getVideoRenderPlayer(resID);
		if (NULL != pVideoRenderPlayer && videoProjector->UninstallVideoRenderPlayer(resID, pVideoRenderPlayer)) {
			MSP_LOG_INFO << "cid(" << resID << ") uninstall video render Player";
		} else {
			MSP_LOG_ERROR << "cid(" << resID << ") uninstall video render player failure !";
		}
	}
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
		//�����е�����ȫ���O��,�O�ó�ȫ��׃����������������O��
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

	//������Ҫ��number��input��output��Ҫ�ŵ�һ���������棬output��input������һ��
	//�����Ҫ�ж�һ�´��������������Ƶ���ȷ�ԡ�


	if (deviceInfo.inputDevInfo.empty() && deviceInfo.outputDevInfo.empty()) {
		return MSP_ERR_INVALID_PARAM;
	}

	//��֮ǰ��list�д��������Ϣ�����,���»�ȡ����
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
		MSP_LOG_INFO << "MspAssignSoundCard deviceList speaker=" << deviceInfo.outputDevInfo << ", mic=" << deviceInfo.inputDevInfo;
		std::cout << "soundCardMap " << soundDeviceMap.size();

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

	//2019/06/27 �������� WX223178
	// 1. ��ξ����ַ� 2.ͬ������ 3.����ֵ����0���账�������ڵ��÷����Բ������쳣��ʧ��

	//2019/07/02 ����������media_sdk���������⣬һ��ֻ����һ���ַ�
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
		if (NULL != videoProjector && true == videoProjector->IsCreateVideoChannelCid(videoIt->first)) {//�����ҵ��ر�ʱ�Źر�ý����
			ch->TeardownVideo();
			delete ch;
			//���videoChannelMap�и���videoChannel�Ļ���
			auto itVideoChMap = videoChannelMap.begin();
			while (itVideoChMap != videoChannelMap.end()) {
				if (videoIt->first != itVideoChMap->first && videoIt->second == itVideoChMap->second) {
					MSP_LOG_INFO << "delete copy videoChannel from videoChannelMap, copy_cid:" << itVideoChMap->first;
					videoChannelMap.erase(itVideoChMap++);
					continue;
				}
				itVideoChMap++;
			}
		} else {//�ظ���Ƶ���ҵ��Ҷ�
			MSP_LOG_INFO << "cid(" << videoIt->first << ") not create origin video channel";
			VideoRenderPlayer* pVideoRenderPlayer = VideoRenderPlayerManager_T.getVideoRenderPlayer(videoIt->first);
			if (NULL != pVideoRenderPlayer && videoProjector->UninstallVideoRenderPlayer(videoIt->first, pVideoRenderPlayer)) {
				MSP_LOG_INFO << "cid(" << videoIt->first << ") uninstall video render Player";
			}
			else {
				MSP_LOG_ERROR << "cid(" << videoIt->first << ") uninstall video render player failure !";
			}
		}
		videoChannelMap.erase(videoIt);
	}

	m_UserWindowId2CidMap.clear();
	CLOSEMSG* pCloseMSG = new CLOSEMSG();
	pCloseMSG->cmd = 20480;//���������Դ���Ƶ��
	pCloseMSG->sessionId = id;
	pCloseMSG->userWindowId = -1;
	pCloseMSG->windowHandle = 0;
	//CreateThread(NULL, 0, SendCloseMsgThread, pCloseMSG, 0, NULL);
	boost::thread wsThread([&](void* obj) {
		SendCloseMsgThread(obj);
		}, pCloseMSG);
	wsThread.detach();
	asyncSendIsRuning = false; // ���� ����͸��ý���� �߳�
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
	std::string fmtType = "TIN";//֧��CIF QCIF D1 720P 1080P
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
	if (root["param"]["resID"].empty() && root["param"]["cid"].empty()) {//���ʹ��userWindowId���ýӿڣ���ת��Ϊcid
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
			root["param"].removeMember("userWindowId");//��Ϊmediaģ��û�е�����userWindowId�Ľӿ�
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
	std::string fmt = "CIF";//֧��CIF QCIF D1 720P 1080P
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
		//��resIDҵ��ķ�ӳ����װ������
		videoRender->InstallVideoRenderPlayer(resID, pVideoRenderPlayer);
		pVideoRenderPlayer->startPlay();
	}
	else {
		MSP_LOG_ERROR << "not find MspVideoProjector object of cid:" << resID;
		return MSP_ERR_INVALID_FILE_NOT_EXIST;
	}

	if (0 != iUserWindowId) {//ʹ�� �û���Ƶ����,����userWindowId��cid��ϵ���������ʹ��userWindowId��ת��Ϊcid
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
	// 0-3 Ĭ�ϳ�ʼ��Ϊ 0 result 4 �ֽ�

	// 4-7 Ϊ rsp 4 �ֽ�
	for (int i = 0; i < 4; i++) {
		unsigned char ch = (655611 >> (8 * i)) & 0xFF;
		buffer[4 + i] = ch;
	}
	// 8-23 format 16 �ֽ�
	strcpy((char*)&buffer[8],data->format);

	// 24-27 len 4 �ֽ�
	for (int i = 0; i < 4; i++) {
		unsigned char ch = (data->len >> (8 * i)) & 0xFF;
		buffer[24 + i] = ch;
	}

	// 28-31 cid  4 �ֽ�
	for (int i = 0; i < 4; i++) {
		unsigned char ch = (data->cid >> (8 * i)) & 0xFF;
		buffer[28 + i] = ch;
	}

	// 32 ֮�� len ���ȵ� �������� ���� 
	memcpy(&buffer[32], data->data, data->len);
}

/*
typedef struct MediaDataSendBuf{
	unsigned int result; // 4
	unsigned int rsp;   // 4 
	char format[16];    // 16
	unsigned int dataLen; // 4
	unsigned int cid; // 4
	unsigned char* data; //datalen
}MediaDataSendBuf;  size: 
���������������ȥ ����
*/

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

		// �ͷ� uint8_t* ָ����ڴ�
		if (frontElement.second != nullptr) {
			free(frontElement.second);  // �ͷŶ�̬������ڴ�
			frontElement.second = nullptr; // ��������ָ��
		}

		// �Ƴ������еĵ�һ��Ԫ��
		m_MediaDataDeque.pop_front();
	}
}

void MspServiceMedia::clearMediaDataDeque()
{
	boost::mutex::scoped_lock guard(mutexMediaDataDeque);
	for (auto& item : m_MediaDataDeque) {
		delete[] item.second;  // �ͷ� uint8_t* ָ����ڴ�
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