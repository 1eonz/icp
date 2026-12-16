#include <thread>
#include <chrono>
#include <boost/thread/locks.hpp>
#include <boost/chrono/chrono.hpp>
#include <boost/thread/thread_time.hpp>

#include "common/log/logsrv.h"
#include "common/msp_common_def.h"
#include "msp_media_manager.h"
#include "msp_video_render.h"

MspMediaManager::MspMediaManager()
{
    MSP_LOG_ENTER;
    MSP_LOG_EXIT;
}

MspMediaManager::~MspMediaManager()
{
    MSP_LOG_ENTER;
    MSP_LOG_EXIT;
}

MspMediaManager &MspMediaManager::getInstance() {
	static MspMediaManager instance;
	return instance;
}

bool MspMediaManager::isMultiResource(MSISDN64 resID)
{
	return false;
}

MSISDN64 MspMediaManager::getLogicalResid(MSISDN64 physicalResid)
{
	return physicalResid;
}

VideoRenderer64* MspMediaManager::getRender(MSISDN64 resID)
{
	MSP_LOG_ENTER << "resID: "<< resID;

	std::map <MSISDN64, MspVideoProjector*>::iterator iter = videoProjectorsMap.find(resID);
	if (iter == videoProjectorsMap.end())
	{
		return NULL;
	}
    MSP_LOG_EXIT;
	return iter->second;
}

VideoRenderer64* MspMediaManager::getRender4MultiResource(MSISDN64 resID)
{
	MSP_LOG_ENTER << "resID: " << resID;

	return NULL;
}

VideoRenderer64* MspMediaManager::new_renderer4MultiResource(MSISDN64 resID)
{
	MSP_LOG_ENTER << "resID: " << resID;

	return NULL;
}

// to construct one VideoRenderer64 object for a video resource.
VideoRenderer64* MspMediaManager::new_renderer(MSISDN64 resID)
{
	MSP_LOG_ENTER << "resID: " << resID;

	std::map <MSISDN64, MspVideoProjector*>::iterator iter = videoProjectorsMap.find(resID);
	
	if (iter == videoProjectorsMap.end())
	{
		
		MspVideoProjector *videoRender = new MspVideoProjector(resID);
		if (NULL == videoRender)
		{
			return NULL;
		}
		(void)videoProjectorsMap.insert(std::pair <MSISDN64, MspVideoProjector*>(resID, videoRender));
		return videoRender;
		
	}
	return iter->second;
}

VideoRenderer64* MspMediaManager::copy_renderer(MSISDN64 user, MSISDN64 peerUser)
{
	MSISDN64 eUser = 0;
	MSISDN64 ePeerUser = 0;
	MspVideoProjector* videoRender = NULL;
	std::map <MSISDN64, MspVideoProjector*>::iterator iter = videoProjectorsMap.begin();
	while (iter != videoProjectorsMap.end())
	{
		iter->second->GetResourceID(eUser, ePeerUser);
		if (eUser == user && ePeerUser == peerUser) {
			MSP_LOG_ENTER << "[copy_renderer] user: " << user << ", peerUser: " << peerUser << ", get exist MspVideoProjector, cid: " << iter->first;
			videoRender = iter->second;
		}
		iter++;
	}
	if (NULL == videoRender) {
		MSP_LOG_ENTER << "[copy_renderer] user: " << user << ", peerUser: " << peerUser << ", get MspVideoProjector failure !";
	}
	return videoRender;
}

// to Destruct one VideoRenderer64 object for a video resource.
void MspMediaManager::del_renderer(MSISDN64 resID)
{
	MSP_LOG_ENTER << "resID: " << resID;

	std::map <MSISDN64, MspVideoProjector*>::iterator iter = videoProjectorsMap.find(resID);
	if (iter == videoProjectorsMap.end())
	{
		MSP_LOG_INFO << "not find MspVideoProjector, resID: " << resID;
		return;
	}
	delete iter->second;

	videoProjectorsMap.erase(iter);
}
