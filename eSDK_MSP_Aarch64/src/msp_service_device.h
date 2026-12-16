#ifndef ESDK_MSP_SERVICE_DEVICE_H
#define ESDK_MSP_SERVICE_DEVICE_H
#pragma once

#include "json/include/json.h"
#include <map>
#include <thread>
#include <boost/thread/mutex.hpp>
#include <boost/thread/condition_variable.hpp>

using namespace std;


extern int GetLocalIPAddrEx(const char *server_address, char *local_ip, const unsigned int ip_length);

class MsgDispatcher;
class MspServiceDevice {
public:
    MspServiceDevice(int cid, MsgDispatcher* pMsgDispatcher);

    ~MspServiceDevice(void);

public:
    bool ProcessRecvMsg(Json::Value &, Json::Value &);

	int MspGetLocalIP(Json::Value& param, Json::Value& jsonRsp);

	int MspModifyMdcIP(Json::Value& param, Json::Value& jsonRsp);

    int MspClientLogOut(Json::Value &param, Json::Value &jsonRsp);

    int MspPlayTone(Json::Value &param, Json::Value &jsonRsp);

    int MspStopTone(Json::Value &param, Json::Value &jsonRsp);

    int MspGetAudioDev(Json::Value &param, Json::Value &jsonRsp);

    int MspGetSupportRes(Json::Value &param, Json::Value &jsonRsp);

    int MspPlayAudioShortMsg(Json::Value &param, Json::Value &jsonRsp);

    int MspSetRingVolume(Json::Value &param, Json::Value &rsp);
    
private:
	int  id = -1;
    int  ringRes = -1;
    int  playDuration;
    boost::mutex mutexPlay;
    boost::condition_variable playCond;
    MsgDispatcher *m_pMsgDispatcher;
};

enum DEVICE_CMD{
    DEVICE_CMD_BEGIN = 0,
    DEVICE_CMD_GET_LOCAL_IP,
    DEVICE_CMD_CLIENT_LOG_OUT,
    DEVICE_CMD_PLAY_NOTE,
    DEVICE_CMD_STOP_NOTE,
    DEVICE_CMD_GET_AUDIO_DEV,
    DEVICE_CMD_GET_VIDEO_DEV,
	DEVICE_CMD_GET_SUPPORT_RES,
	DEVICE_CMD_MODIFY_MDCIP,
    DEVICE_CMD_PLAY_AUDIO_SHORT_MSG,
    DEVICE_CMD_SET_RING_GAIN,
    DEVICE_CMD_END
};

typedef struct {
    unsigned int cmd;

    int (MspServiceDevice::*classFun)(Json::Value &, Json::Value &);
} MSP_SERVICE_DEVICE_HANDLER;
#endif //ESDK_MSP_SERVICE_DEVICE_H