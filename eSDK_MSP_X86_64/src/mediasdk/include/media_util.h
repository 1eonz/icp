#ifndef MEDIA_UTIL_H
#define MEDIA_UTIL_H

#include "media_export.h"
#include "mediastreamer2/mscommon.h"
#include "ortp/ortp.h"
#include <list>
#include <string>

#define MAX_VOL_GAIN_DB  10
#define MIN_VOL_GAIN_DB  0
#define MEDIA_SDK_MAX_DEV_NAME 1024

typedef enum
{
	MEDIA_SDK_DEBUG = 0,
	MEDIA_SDK_INFO,
	MEDIA_SDK_WARN,
	MEDIA_SDK_ERROR,
	MEDIA_SDK_FATAL
}MEDIA_SDK_LOG_LEVEL;

typedef void MediaSDKLogOut(int level, char* str);

#ifdef __cplusplus
extern "C" {
#endif
	bool mediasdk_init(MediaSDKLogOut logFun);
	void mediasdk_exit();
	bool mediasdk_getAudioDev(MSList **devLst, bool isInput);
	void mediasdk_freeList(MSList* list);
	int mediasdk_getAllSupportedResolution();
	std::string GetMillitm();
#ifdef __cplusplus
}
#endif


#endif
