//
// Created by p00451414 on 2019/5/5.
//

#ifndef ESDK_MSP_MSGDISPATCHER_H
#define ESDK_MSP_MSGDISPATCHER_H
#pragma once

#include "msp_service_device.h"
#include "msp_service_media.h"
#include "msp_service_window.h"
#include "json/include/json.h"
#include "string"
#include <mutex>
#include <map>

class MsgDispatcher {
public:
    MsgDispatcher(int cid);

    ~MsgDispatcher(void);
    bool dispatchMsg(std::string&, std::string &);
	void updateUserWindowId2Cid(int userWindowId, int cid);
	int  fromUserwindowidGetCid(int userWindowId);
	void deleteUserWindowId2Cid(int userWindowId, int cid = 0);
	void deleteCid2WindowInfo(int cid);
	void deleteALLCid2WindowInfo();
	void deleteAllUserWindowId2Cid();

private:
	int id;
    MspServiceDevice *mspDeviceHandler;
	MspServiceMedia* mspMediaHandler;
	MspServiceWindow* mspWindowHandler;

	std::map<int, int> m_UserWindowId2CidMap;// userWindowId cid 
	std::mutex m_UserWindowId2CidMapLock;
};


#endif //ESDK_MSP_MSGDISPATCHER_H
