#ifndef MEDIA_UTIL_H
#define MEDIA_UTIL_H

#include "media_export.h"
#include "mediastreamer2/mscommon.h"
#include "ortp/ortp.h"
#include <list>
#include <string>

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

MEDIA_IMPORT_EXPORT bool mediasdk_init(MediaSDKLogOut logFun);
MEDIA_IMPORT_EXPORT void mediasdk_exit();
MEDIA_IMPORT_EXPORT bool mediasdk_getAudioDev(MSList **devLst, bool isInput);
MEDIA_IMPORT_EXPORT void mediasdk_freeList(MSList* list);
MEDIA_IMPORT_EXPORT int mediasdk_getAllSupportedResolution();

#ifdef __cplusplus
}
#endif


#endif
