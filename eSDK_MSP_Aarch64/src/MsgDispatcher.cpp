//
// Created by p00451414 on 2019/5/5.
//
#include "msp_service_s.h"
#include "MsgDispatcher.h"
#include "json/include/json.h"
#include "logsrv.h"

/**
 * @ClassName MsgDispatcher
 * @Description //TODO
 * @Author p00451414
 * @Date 2019/5/5 9:33
 * @Version 1.0
**/

const unsigned int MspServiceFlag = 1;
const unsigned int DeviceManageFlag = 2;
const unsigned int VideoWindowServiceFlag = 3;


MsgDispatcher::MsgDispatcher(int cid){
    MSP_LOG_ENTER;
	id = cid;
    mspDeviceHandler = new MspServiceDevice(id,this);
	mspMediaHandler = new MspServiceMedia(id, this);
	mspWindowHandler = new MspServiceWindow(id, this);
    MSP_LOG_EXIT;
}

MsgDispatcher::~MsgDispatcher() {
    MSP_LOG_ENTER;
    delete mspDeviceHandler;
    mspDeviceHandler = NULL;
    delete mspMediaHandler;
	mspMediaHandler = NULL;
	delete mspWindowHandler;
	mspWindowHandler = NULL;
    MSP_LOG_EXIT;
}

bool MsgDispatcher::dispatchMsg(std::string &req, std::string &rsp) 
{
    if (req.length() == 0) {
        MSP_LOG_INFO << "receive empty msg: " << req;
        return false;

    }

    Json::Reader reader;
    Json::Value root, jsonRsp;

    bool parseFlag = false;
    try {
        parseFlag = reader.parse(req, root, false); 
        if (parseFlag) {
            if (root.type() == Json::objectValue) {
                MSP_LOG_INFO << "[dispatchMsg] session_id:" << id;
                unsigned int cmd = (0xFFFFF & (root["cmd"].asUInt() >> 16));
                if (root.isMember("cmd_cover")) {
                    cmd = (0xFFFFF & (root["cmd_cover"].asUInt() >> 16));
                    root["cmd"] = root["cmd_cover"].asUInt();
                }
                switch (cmd) {
                    case MspServiceFlag: {
                        auto flag = mspMediaHandler->ProcessRecvMsg(root, jsonRsp);
                        rsp = jsonRsp.toStyledString();
                        return flag;
                    }

                    case DeviceManageFlag:{
                        auto flag = mspDeviceHandler->ProcessRecvMsg(root, jsonRsp);
                        rsp = jsonRsp.toStyledString();
                        return flag;
					}

					case VideoWindowServiceFlag: {//0x3000X
						auto flag = mspWindowHandler->ProcessRecvMsg(root, jsonRsp);
						rsp = jsonRsp.toStyledString();
						return flag;
					}
                    default:
                        break;
                }
            }
        }
    }
    catch (...) {
        MSP_LOG_ERROR << "process msg failed!";
        return false;
    }
    MSP_LOG_ERROR << "Dispatch msg failed:" << req;
    return false;
}

void MsgDispatcher::updateUserWindowId2Cid(int userWindowId, int cid)
{
    m_UserWindowId2CidMapLock.lock();
    std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.find(userWindowId);
    if (itMap != m_UserWindowId2CidMap.end()) {
        MSP_LOG_INFO << "[updateUserWindowId2Cid] update oldcid:" << itMap->second << ", newcid" << cid << ", userWindowId:" << userWindowId;
        itMap->second = cid;
    }
    else {
        MSP_LOG_INFO << "[updateUserWindowId2Cid]  new   oldcid:" << itMap->second << ", newcid" << cid << ", userWindowId:" << userWindowId;
        m_UserWindowId2CidMap.insert(std::map<int, int>::value_type(userWindowId, cid));
    }
    m_UserWindowId2CidMapLock.unlock();
}

void MsgDispatcher::deleteUserWindowId2Cid(int userWindowId, int cid)
{
    m_UserWindowId2CidMapLock.lock();
    if (0 != userWindowId) {
        std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.find(userWindowId);
        if (itMap != m_UserWindowId2CidMap.end()) {
            MSP_LOG_INFO << "[deleteUserWindowId2Cid] (userWindowId) cid:" << cid << ", userWindowId:" << userWindowId;
            m_UserWindowId2CidMap.erase(itMap);
        }
    }
    else {
        std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.begin();
        while (itMap != m_UserWindowId2CidMap.end()) {
            if (cid == itMap->second) {
                MSP_LOG_INFO << "[deleteUserWindowId2Cid] (cid) cid:" << cid << ", userWindowId:" << itMap->first;
                m_UserWindowId2CidMap.erase(itMap);
                break;
            }
            itMap++;
        }
    }
    m_UserWindowId2CidMapLock.unlock();

}

void MsgDispatcher::deleteCid2WindowInfo(int cid)
{
    mspWindowHandler->deleteCid2WindowInfo(cid);
}

int MsgDispatcher::fromUserwindowidGetCid(int userWindowId)
{
    int cid = 0;
    m_UserWindowId2CidMapLock.lock();
    std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.find(userWindowId);
    if (itMap != m_UserWindowId2CidMap.end()) {
        cid = itMap->second;
    }
    m_UserWindowId2CidMapLock.unlock();
    return cid;
}


void MsgDispatcher::deleteALLCid2WindowInfo()
{
    mspWindowHandler->deleteALLCid2WindowInfo();
}
void MsgDispatcher::deleteAllUserWindowId2Cid()
{
    m_UserWindowId2CidMapLock.lock();
    std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.begin();
    while (itMap != m_UserWindowId2CidMap.end()) {
        m_UserWindowId2CidMap.erase(itMap);
        itMap = m_UserWindowId2CidMap.begin();
    }
    m_UserWindowId2CidMapLock.unlock();
}