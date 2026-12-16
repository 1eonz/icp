#include <memory>
#include <string>
#include <thread>
#include <vector>
#include <thread>
#include <chrono>
#include <iostream>
#include "MsgDispatcher.h"
#include <boost/thread/locks.hpp>
#include <boost/chrono/chrono.hpp>
#include <boost/thread/thread_time.hpp>
#include <boost/beast/core/detail/base64.hpp>
#include <boost/archive/iterators/base64_from_binary.hpp>
#include <boost/archive/iterators/binary_from_base64.hpp>
#include <boost/archive/iterators/transform_width.hpp>

#include "AppContext.h"
#include "StringUtil.h"
#include "media_util.h"
#include "msp_service_s.h"
#include "ring_stream_itf.h"
#include "msp_service_device.h"
#include "msp_service_media.h"
#include "mediastreamer2/mediastream.h"
#include "WsManager.h"

extern int g_language;
extern severity_level logLevel;
extern char *g_pMspVersion;

extern bool g_msp_has_used;
const std::string configIniFileName = ".//MSP_Config.ini";
using namespace std;

#define MAX_VOL_GAIN_DB  10
#define MIN_VOL_GAIN_DB  0
static int VOL_GAIN_SCOPE = MAX_VOL_GAIN_DB - MIN_VOL_GAIN_DB;

const MSP_SERVICE_DEVICE_HANDLER MspSrvDevHandler[] = {
	{ DEVICE_CMD_BEGIN,                      nullptr },
	{ DEVICE_CMD_GET_LOCAL_IP,               &MspServiceDevice::MspGetLocalIP },
	{ DEVICE_CMD_CLIENT_LOG_OUT,             &MspServiceDevice::MspClientLogOut },
	{ DEVICE_CMD_PLAY_NOTE,                  &MspServiceDevice::MspPlayTone },
	{ DEVICE_CMD_STOP_NOTE,                  &MspServiceDevice::MspStopTone },
	{ DEVICE_CMD_GET_AUDIO_DEV,              &MspServiceDevice::MspGetAudioDev },
	{ DEVICE_CMD_GET_VIDEO_DEV,              nullptr },
	{ DEVICE_CMD_GET_SUPPORT_RES,            &MspServiceDevice::MspGetSupportRes },
	{ DEVICE_CMD_MODIFY_MDCIP,               &MspServiceDevice::MspModifyMdcIP },
	{ DEVICE_CMD_PLAY_AUDIO_SHORT_MSG,       &MspServiceDevice::MspPlayAudioShortMsg },
	{ DEVICE_CMD_SET_RING_GAIN,              &MspServiceDevice::MspSetRingVolume },
	{ DEVICE_CMD_END_LINK,                   &MspServiceDevice::MspEndLink },
	{ DEVICE_CMD_AUTO_UPDATE_MSP,            &MspServiceDevice::UpgradeMSPAutomatic },
	{ DEVICE_CMD_UPDATE_MSP_STATUS,          &MspServiceDevice::UpgradeMSPStatus },
	{ DEVICE_CMD_CHANGE_LANGUAGE,            &MspServiceDevice::ChangeLanguage },
	{ DEVICE_CMD_END,                        nullptr },
};

MspServiceDevice::MspServiceDevice(int cid, MsgDispatcher *pMsgDispatcher) : id(cid), m_pMsgDispatcher(pMsgDispatcher){
    MSP_LOG_ENTER;
    MSP_LOG_EXIT;
    return;
}

MspServiceDevice::~MspServiceDevice(void) {
    MSP_LOG_ENTER;
    if (-1 != ringRes) {
        RingStreamHelper::ringstop(ringRes);
    }
    MSP_LOG_EXIT;
}

bool MspServiceDevice::ProcessRecvMsg(Json::Value &root, Json::Value &jsonRsp) {
    MSP_LOG_INFO << "device message";
    unsigned int ret = 404;
    try {
        unsigned int cmd = (0xFFFF & root["cmd"].asUInt());
        if (DEVICE_CMD_CLIENT_LOG_OUT != cmd) {
            MSP_LOG_INFO << "MspServiceDevice msg: " << root.toStyledString();
        }
        if ((cmd <= DEVICE_CMD_BEGIN) || (cmd >= DEVICE_CMD_END)) {
            return false;
        }
        ret = (this->*(MspSrvDevHandler[cmd].classFun))(root["param"], jsonRsp);
        if (ret == MSP_NO_RSP) {
            return false;
        }
        if (!root["reqId"].isNull()) jsonRsp["reqId"] = root["reqId"];
        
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

int MspServiceDevice::MspGetLocalIP(Json::Value &param, Json::Value &jsonRsp) {
	const char* destIP = param["server"].asCString();
	char localIP[MAX_IP_LEN] = { 0 };
    char mdcIP[MAX_IP_LEN] = { 0 };
	int ret = 0;
    std::string serverDomain = "";
    if (param.isMember("serverDomain")) {
        serverDomain = param["serverDomain"].asCString();
    }

    if( (ret = GetLocalIPAddrEx(destIP, localIP, mdcIP, 20)) != 0 ) {
        ret = GetLocalIPAddr(destIP, localIP, mdcIP, 20);
    }
	if (ret == 0) {
        jsonRsp["log_level"] = logLevel;
		jsonRsp["localIP"] = localIP;
		jsonRsp["mspVersion"] = g_pMspVersion;
        int result = AppContext_T.ModifyMdcIP(mdcIP, serverDomain.c_str());
        if (1 == result) {
            jsonRsp["mdcip"] = mdcIP;
        }
	}
    MSP_LOG_INFO << "MspGetLocalIP response:" << jsonRsp.toStyledString();
    return ret;
}

int MspServiceDevice::MspModifyMdcIP(Json::Value& param, Json::Value& jsonRsp) {
	int ret = 0;
	if (param["mdcip"].empty()) {
		MSP_LOG_ERROR << "mdcip is empty";
		return MSP_ERR_INVALID_PARAM;
	}
    std::string serverDomain = "";
    if (param.isMember("serverDomain")) {
        serverDomain = param["serverDomain"].asCString();
    }
	int result = AppContext_T.ModifyMdcIP(param["mdcip"].asCString(), serverDomain.c_str());
	if (1 == result) {
		jsonRsp["mdc_result"] = 0;
		jsonRsp["mdcip"] = param["mdcip"].asCString();
	}
	else {
		jsonRsp["mdc_result"] = 1;
	}
	return ret;
}

int MspServiceDevice::MspPlayTone(Json::Value &param, Json::Value &jsonRsp) {
    boost::mutex::scoped_lock guard(mutexPlay);
    UINT32 type = param["type"].asUInt();
    UINT32 cid = 0, delay = 0, duration = 0, playcount = 0;
    const char *device = NULL;

    if (param["cid"].type() != Json::nullValue) {
        cid = param["cid"].asUInt();
    }

    jsonRsp["cid"] = Json::Value(cid);

    if (param["delay"].type() != Json::nullValue) {
        delay = param["delay"].asUInt();
    }

    if (param["duration"].type() != Json::nullValue) {
        duration = param["duration"].asUInt();
    }

    if (param["playcount"].type() != Json::nullValue) {
        playcount = param["playcount"].asUInt();
    }

    if (param["device"].type() != Json::nullValue) {
        device = param["device"].asCString();
    }

    const char *filename;
    if (g_language == 1) {
        switch (type) {
        case 0:
            filename = "./audio/In.wav";
            break;
        case 1:
            filename = "./audio/ringback.wav";
            break;
        case 2:
            filename = "./audio/note.wav";
            break;
        case 3:
            //对端正在通话中
            filename = "./audio/cn/183.wav";
            break;
        case 4:
            //对端无法接通
            filename = "./audio/cn/403.wav";
            break;
        case 5:
            //对端号码不存在
            filename = "./audio/cn/404.wav";
            break;
        case 6:
            //本段没有权限
            filename = "./audio/cn/451.wav";
            break;
        case 7:
            //对端没有权限
            filename = "./audio/cn/452.wav";
            break;
        case 8:
            //对端无应答
            filename = "./audio/cn/480.wav";
            break;
        case 9:
            //对端正忙
            filename = "./audio/cn/486.wav";
            break;
        case 10:
            //拨打业务无法支持
            filename = "./audio/cn/488.wav";
            break;
        default:
            return MSP_ERR_INVALID_PARAM;
        }
    }
    if (g_language == 2) {
        switch (type) {
        case 0:
            filename = "./audio/In.wav";
            break;
        case 1:
            filename = "./audio/ringback.wav";
            break;
        case 2:
            filename = "./audio/note.wav";
            break;
        case 3:
            //对端正在通话中
            filename = "./audio/en/183.wav";
            break;
        case 4:
            //对端无法接通
            filename = "./audio/en/403.wav";
            break;
        case 5:
            //对端号码不存在
            filename = "./audio/en/404.wav";
            break;
        case 6:
            //本段没有权限
            filename = "./audio/en/451.wav";
            break;
        case 7:
            //对端没有权限
            filename = "./audio/en/452.wav";
            break;
        case 8:
            //对端无应答
            filename = "./audio/en/480.wav";
            break;
        case 9:
            //对端正忙
            filename = "./audio/en/486.wav";
            break;
        case 10:
            //拨打业务无法支持
            filename = "./audio/en/488.wav";
            break;
        default:
            return MSP_ERR_INVALID_PARAM;
        }
    }

    MSP_LOG_INFO << "MspPlayTone: " << filename;
    if (!boost::filesystem::exists(filename)) {
        return MSP_ERR_INVALID_FILE_NOT_EXIST;
    }
    if (ringRes != -1)
    {
        RingStreamHelper::ringstop(ringRes);
        if (playDuration > 0)
        {

            playCond.notify_all();
        }
    }
    float ringVolume = AppContext_T.GetRingVolume();
    int ret = RingStreamHelper::ringstart(filename, delay, duration, playcount, ringVolume, device);
    playDuration = duration;
    if (ret < 0) 
    {
        return MSP_FAILED;
    }
    ringRes = ret;
	m_cidmap[(int)cid] = ringRes;   // 覆盖写：同cid再次play_tone（如无应答前转第二路振铃）时更新为最新ring id，
	                                // 否则stop_tone停的是已停止的旧id并误报成功，导致通话中回铃音持续播放
    if (playDuration > 0)
    {
        std::thread playThread([&]() {
			MSP_LOG_INFO << "Start new thread";
            boost::mutex::scoped_lock guard(mutexPlay);

            boost::chrono::system_clock::time_point time_limit = boost::chrono::system_clock::now() + boost::chrono::milliseconds(playDuration);
            if (playCond.wait_until(guard, time_limit) == boost::cv_status::timeout)
            {
                MSP_LOG_INFO << "MspServiceDevice, play timeout!";
                RingStreamHelper::ringstop(ringRes);
                ringRes = -1;
                playDuration = 0;
                return;
            }
            MSP_LOG_INFO << "MspServiceDevice, play stop!";
        });
        playThread.detach();
    }
    return MSP_SUCCESS;
    
}

int MspServiceDevice::MspStopTone(Json::Value &param, Json::Value &jsonRsp)
{
    MSP_LOG_ENTER;
    boost::mutex::scoped_lock guard(mutexPlay);

    if (param["cid"].type() != Json::nullValue) {
        int cid = param["cid"].asUInt();
        if (cid == 0) {
            std::map<int, int>::iterator it;
            for (it = m_cidmap.begin(); it != m_cidmap.end(); ) {
                int ringid = it->second;
                it = m_cidmap.erase(it);          // V1120.10: erase returns the next valid iterator; never ++it after erase
                RingStreamHelper::ringstop(ringid);
            }
            MSP_LOG_EXIT;
            return MSP_SUCCESS;
        } else {
            auto item = m_cidmap.find(cid);
            if (item != m_cidmap.end()) {
                int ringid = item->second;
                m_cidmap.erase(item);
                RingStreamHelper::ringstop(ringid);
                MSP_LOG_EXIT;
                return MSP_SUCCESS;
            }
        }
    }
    MSP_LOG_EXIT;
    return MSP_ERR_RESOURCE_NOT_EXIST;
}

int MspServiceDevice::MspClientLogOut(Json::Value &param, Json::Value &jsonRsp) {
    ClientLogOut(param["logLevel"].asInt(), param["logMsg"].asCString());
    return MSP_SUCCESS;
}

int MspServiceDevice::MspGetAudioDev(Json::Value &param, Json::Value &jsonRsp)
{
    MSList *lst = NULL;
	MSSndCardManager *cm;
	cm = ms_snd_card_manager_get();
	ms_snd_card_manager_reload(cm);
    if (mediasdk_getAudioDev(&lst, false))
    {
        Json::Value output;
        MSList *sp = lst;
        while (sp != NULL)
        {
            output.append(Json::Value((char*)sp->data));
            sp = sp->next;
        }
        jsonRsp["output"] = output;//Json::Value(output.toStyledString());
        mediasdk_freeList(lst);
        lst = NULL;
    }
    if (mediasdk_getAudioDev(&lst, true))
    {
        Json::Value input;
        MSList *mic = lst;
        while (mic != NULL)
        {
            input.append(Json::Value((char*)mic->data));
            mic = mic->next;
        }
        jsonRsp["input"] = input;//Json::Value(input.toStyledString());;
        mediasdk_freeList(lst);
        lst = NULL;
    }
    return MSP_SUCCESS;
}

int MspServiceDevice::MspGetSupportRes(Json::Value &param, Json::Value &jsonRsp)
{
    MSP_LOG_ENTER;
    jsonRsp["support"] = Json::Value(mediasdk_getAllSupportedResolution());
	jsonRsp["msp_first_use"] = Json::Value(!g_msp_has_used);
    MSP_LOG_EXIT;
    return MSP_SUCCESS;
}

bool Base64Encode(const string& input, string* output) {
    typedef boost::archive::iterators::base64_from_binary<boost::archive::iterators::transform_width<string::const_iterator, 6, 8> > Base64EncodeIterator;
    stringstream result;
    copy(Base64EncodeIterator(input.begin()), Base64EncodeIterator(input.end()), ostream_iterator<char>(result));
    size_t equal_count = (3 - input.length() % 3) % 3;
    for (size_t i = 0; i < equal_count; i++) {
        result.put('=');
    }
    *output = result.str();
    return output->empty() == false;
}

bool Base64Decode(const std::string& input, std::string* output) {
    typedef boost::archive::iterators::transform_width<boost::archive::iterators::binary_from_base64<std::string::const_iterator>, 8, 6> Base64DecodeIterator;
    std::stringstream result;
    try {
        copy(Base64DecodeIterator(input.begin()), Base64DecodeIterator(input.end()), ostream_iterator<char>(result));
    }
    catch (...) {
        return false;
    }
    *output = result.str();
    return output->empty() == false;
}

void strReplace(std::string& strContent, const char* pszOld, const char* pszNew)
{
    std::string::size_type nPos = 0;
    while (true)
    {
        nPos = strContent.find(pszOld, nPos);
        if (nPos == std::string::npos)
        {
            break;
        }
        strContent.replace(nPos, strlen(pszOld), pszNew);
        nPos += strlen(pszNew); //防止重复替换 避免死循环
    }
}

int MspServiceDevice::MspPlayAudioShortMsg(Json::Value& param, Json::Value& jsonRsp) {
    MSP_LOG_ENTER;
    std::string strAudioMsg = "";
    std::string *pStrAudioMsg = &strAudioMsg;
    boost::mutex::scoped_lock guard(mutexPlay);
    std::string base64AudioMsg = "";
    UINT32 cid = 0, delay = 0, duration = 0, playcount = 1;

    if (param["audioMsg"].empty()) {
        MSP_LOG_ERROR << "[MspPlayAudioShortMsg] audioMsg is empty";
        return MSP_ERR_INVALID_PARAM;
    }
    base64AudioMsg = param["audioMsg"].asString();
    strReplace(base64AudioMsg, "\-", "+");
    strReplace(base64AudioMsg, "\_", "/");
    MSP_LOG_INFO << "[MspPlayAudioShortMsg] base64AudioMsg: " << base64AudioMsg;

    const char* device = NULL;
    const char* filename = ".\\audioShortMsg.amr";
    char *buffer = (char*)malloc(10000000);
    char *pTempChar = buffer;
    memset(buffer, 0, 10000000);
    size_t length = Base64DecodeEx(base64AudioMsg, buffer, 10000000);
    MSP_LOG_INFO << "[MspPlayAudioShortMsg] strAudioMsg bin lenght=" << length;

    //读取语音短消息数据到临时文件
    FILE *ftemp = NULL;
    if (NULL == (ftemp = fopen(filename, "wb+")))
    {
        MSP_LOG_ERROR << "create file:" << filename << " failed.";
        return MSP_ERR_INVALID_PARAM;
    }
    fwrite(buffer, sizeof(unsigned char), length, ftemp);
    fclose(ftemp);
    MSP_LOG_INFO << "[MspPlayAudioShortMsg] strAudioMsg: " << buffer;
    free(buffer);
    return MSP_SUCCESS;
}

int MspServiceDevice::MspSetRingVolume(Json::Value &param, Json::Value &rsp)
{
	int newVolume = 0;
	if (!param["newVolume"].empty())
	{
		newVolume = param["newVolume"].asInt();
	}
	else {
		return MSP_ERR_INVALID_PARAM;
	}

	if (newVolume < 0) {
		newVolume = 0;
	}

	if (newVolume > 100) {
		newVolume = 100;
	}
	rsp["newVolume"] = newVolume;
	auto totalVolume = (float)(MIN_VOL_GAIN_DB + (newVolume * VOL_GAIN_SCOPE)/100);
	AppContext_T.SetRingVolume(totalVolume);
    
    MSP_LOG_INFO << "set Ring Volume: " << AppContext_T.GetRingVolume();

	return MSP_SUCCESS;
}

int MspServiceDevice::MspEndLink(Json::Value &param, Json::Value &rsp)
{
    WsManager::getInstance()->closeSslSession(id);
    return MSP_SUCCESS;
}

int MspServiceDevice::UpgradeMSPAutomatic(Json::Value &param, Json::Value &jsonRsp)
{
	MSP_LOG_INFO << "[" << __FUNCTION__ << "] entry.";
	std::string strDir = "C:\\dc_temp";
	char installFilePath[1024] = "updateMsp.bat";
	if (param["downloadUrl"].empty()) {
		MSP_LOG_ERROR << "downloadUrl is null";
		return MSP_ERR_INVALID_PARAM;
	}
	if (param["local_ip"].empty()) {
		MSP_LOG_ERROR << "local_ip is null";
		return MSP_ERR_INVALID_PARAM;
	}
	std::string strUrl = param["downloadUrl"].asString();
	std::string local_ip = param["local_ip"].asString();
	std::string strFileName = strUrl.substr(strUrl.find_last_of("/")+1);
	if (param["downloadDir"].empty()) {
		MSP_LOG_INFO << "save MSP pkg use default path: " << strDir;
	} else {
		strDir = param["downloadDir"].asString();
		MSP_LOG_INFO << "directory of save MSP pkg is: " << strDir;
	}
	strFileName = "eSDK_ICP_MSP.zip";
	MSP_LOG_INFO << "[" << __FUNCTION__ << "] " << "downloadUrl=" << strUrl << ", downloadDir=" << strDir << ", installPkgFileName=" << strFileName << ", local_ip=" << local_ip;
	jsonRsp["deamonResultParams"] = Json::objectValue;
	int iRet = m_HttpSocket.DownloadMspInstallPkgFile(strUrl, strDir, strFileName, local_ip);
	if (0 != iRet) {
		switch (iRet) {
		case 400:
			jsonRsp["deamonResultParams"]["errCode"] = "400";
			jsonRsp["deamonResultParams"]["errReason"] = "Failed to access the target server.";
			break;
		case 417:
			jsonRsp["deamonResultParams"]["errCode"] = "417";
			jsonRsp["deamonResultParams"]["errReason"] = "Failed to save and write the file.";
			break;
		case 418:
			jsonRsp["deamonResultParams"]["errCode"] = "418";
			jsonRsp["deamonResultParams"]["errReason"] = "The local disk space is less than 300 MB.";
			break;
		case 404:
			jsonRsp["deamonResultParams"]["errCode"] = "404";
			jsonRsp["deamonResultParams"]["errReason"] = "The MSP installation package of the corresponding version is not uploaded to the server.";
			break;
		}
		return MSP_ERR_FOR_OTHER_REASON;
	}
	MSP_LOG_INFO << "[" << __FUNCTION__ << "] " << "exe script name:" << installFilePath;
	iRet = WinExec(installFilePath, SW_HIDE);//SW_SHOWNORMAL
	MSP_LOG_INFO << "[" << __FUNCTION__ << "] leave.";
	return MSP_SUCCESS; 
}

int MspServiceDevice::UpgradeMSPStatus(Json::Value &param, Json::Value &jsonRsp)
{
	MSP_LOG_INFO << "[" << __FUNCTION__ << "] entry.";
	try {
		StringUtil::write2IniFile("USAGE_STATUS", "has_used", "true", configIniFileName.c_str());
		g_msp_has_used = true;
	} catch (...) {
		MSP_LOG_ERROR << "Write Config Ini USAGE_STATUS has_used Error";
	}
	return MSP_SUCCESS;
}

int MspServiceDevice::ChangeLanguage(Json::Value &param, Json::Value &jsonRsp)
{
	MSP_LOG_INFO << "[" << __FUNCTION__ << "] entry.";
	std::string strLanguage = "chinese";
	if (param.isMember("language")) {
		std::string strTempLanguage = param["language"].asCString();
		std::transform(strTempLanguage.begin(), strTempLanguage.end(), strTempLanguage.begin(),
			[](unsigned char c) { return std::tolower(c); });
		strLanguage = strTempLanguage;
	}
	if (strLanguage == "english") {
		g_language = 2;
		jsonRsp["desc"] = "language(" + strLanguage + ") set success.";
		jsonRsp["rsp"] = param["cmd"].asUInt();
	} else if(strLanguage == "chinese") {
		g_language = 1;
		jsonRsp["desc"] = "language(" + strLanguage + ") set success.";
		jsonRsp["rsp"] = param["cmd"].asUInt();
	} else {
		MSP_LOG_ERROR << "[" << __FUNCTION__ << "] param.language(" << strLanguage << ") is invalid.";
		jsonRsp["desc"] = "language is invalid.";
		jsonRsp["rsp"] = param["cmd"].asUInt();
		return MSP_ERR_INVALID_PARAM;
	}

	MSP_LOG_INFO << "[" << __FUNCTION__ << "] language='" << strLanguage << "' leave.";
	return MSP_SUCCESS;
}