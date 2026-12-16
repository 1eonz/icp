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

struct BASE64_DEC_TABLE {
	signed char n[256];
 
	BASE64_DEC_TABLE() {
		for (int i = 0; i < 256; ++i)    n[i] = -1;
		for (unsigned char i = '0'; i <= '9'; ++i) n[i] = 52 + i - '0';
		for (unsigned char i = 'A'; i <= 'Z'; ++i) n[i] = i - 'A';
		for (unsigned char i = 'a'; i <= 'z'; ++i) n[i] = 26 + i - 'a';
		n['+'] = 62;
		n['/'] = 63;
	}
	int operator [] (unsigned char i) const { return n[i]; }
};
size_t Base64DecodeEx(const std::string& source, void* pdest, size_t dest_size);

// 录音录像存储 目录位置
static std::string localRecordPath = "";
// 录音录像 所在驱动器 最小可用空间 单位 为GB ,默认 为5GB
static int localRecordMinDiskCap = 5;

#ifdef __cplusplus
extern "C" {
#endif
	bool mediasdk_init(MediaSDKLogOut logFun, int &webcamNums);
	void mediasdk_exit();
	bool mediasdk_getAudioDev(MSList **devLst, bool isInput);
	void mediasdk_freeList(MSList* list);
	int mediasdk_getAllSupportedResolution();
	std::string GetMillitm();
	int GetMspInstallPath(char *dst, int dstsize);
	std::string string_To_UTF8(const std::string & str);
	void setLocalRecordParam(const char* path);
	std::string getRecordPath(const std::string userId);
	void setRecordMinDiskCap(const int DiskCap);
	int getRecordMinDiskCap();
#ifdef __cplusplus
}
#endif


#endif
