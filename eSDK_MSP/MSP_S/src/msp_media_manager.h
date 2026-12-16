#ifndef MSP_MEDIA_MANAGER_H
#define MSP_MEDIA_MANAGER_H
#pragma once
#include "msp_video_render.h"
#include <map>

class MspMediaManager : public MediaManager64
{
public:

	MspMediaManager(void);
	virtual ~MspMediaManager(void);

	static MspMediaManager& getInstance();

	virtual bool isMultiResource(MSISDN64 resID);
	virtual MSISDN64 getLogicalResid(MSISDN64 physicalResid);
	virtual VideoRenderer64* getRender(MSISDN64 resID);
	virtual VideoRenderer64* getRender4MultiResource(MSISDN64 resID);
	virtual VideoRenderer64* new_renderer4MultiResource(MSISDN64 resID);

	// to construct one VideoRenderer object for a video resource.
	virtual VideoRenderer64* new_renderer(MSISDN64 resID);
	virtual VideoRenderer64* copy_renderer(MSISDN64 user, MSISDN64 peerUser);

	// to Destruct one VideoRenderer object for a video resource.
	virtual void del_renderer(MSISDN64 resID);

private:
	std::map<MSISDN64, MspVideoProjector*> videoProjectorsMap;
};


#endif