#include "media_util.h"
#include "mediastreamer2/mswebcam.h"
#include "media_log.h"
#include "media_common.h"
#include "lpconfig.h"
#include "ring_stream_mgr.h"
#include "RecordAPI.h"
#include <algorithm>
#include "AppContext.h"
#include "StringUtil.h"

#define TYPE(val)				(val)
#define CLOCK_RATE(val)			(val)
#define BITS_PER_SAMPLE(val)	(val)
#define ZERO_PATTERN(val)		(val)
#define PATTERN_LENGTH(val)		(val)
#define NORMAL_BITRATE(val)		(val)
#define MIME_TYPE(val)			(val)
#define CHANNELS(val)			(val)
#define FMTP(val)				(val)

PayloadType payload_type_amr475 =
{
        TYPE(PAYLOAD_AUDIO_PACKETIZED),
        CLOCK_RATE(8000),
        BITS_PER_SAMPLE(0),
        ZERO_PATTERN(NULL),
        PATTERN_LENGTH(0),
        NORMAL_BITRATE(4750),
        MIME_TYPE ("AMR")
};

PayloadType payload_type_amr1220={
        TYPE(PAYLOAD_AUDIO_PACKETIZED),
        CLOCK_RATE(8000),
        BITS_PER_SAMPLE(0),
        ZERO_PATTERN(NULL),
        PATTERN_LENGTH(0),
        NORMAL_BITRATE(12200),
        MIME_TYPE ("AMR")
};

MediaSDKLogOut *media_sdk_logger = NULL;

#define ORTP_MODULE_NAME "[ORTP]"
#define ORTP_MODULE_NAME_LEN 6
static void ortp_log_func(OrtpLogLevel lev, const char *fmt, va_list args)
{
	
	char buf[MAX_TRACE_LINE_LEN + ORTP_MODULE_NAME_LEN]={0};

	if (strstr(fmt,"%td")!=NULL || strstr(fmt,"%zu")!=NULL)
	{
		UBP_MEDIA_SDK_INFO("strstr not NULL.");
		return;
	}
	int level = MEDIA_SDK_DEBUG;
	memcpy_s(buf,MAX_TRACE_LINE_LEN,ORTP_MODULE_NAME, ORTP_MODULE_NAME_LEN);
	vsnprintf_s(buf + ORTP_MODULE_NAME_LEN,MAX_TRACE_LINE_LEN,_TRUNCATE,fmt, args);
	try
	{
		switch (lev)
		{
		case ORTP_FATAL:
			level = MEDIA_SDK_FATAL;
			break;

		case ORTP_ERROR:
			level = MEDIA_SDK_ERROR;
			break;

		case ORTP_WARNING:
			level = MEDIA_SDK_WARN;
			break;

		case ORTP_MESSAGE:
			level = MEDIA_SDK_INFO;
			break;

		case ORTP_DEBUG:
			level = MEDIA_SDK_DEBUG;
			break;

		default:
			level = MEDIA_SDK_DEBUG;
			break;
		}
	}
	catch(...)
	{
		UBP_MEDIA_SDK_FATAL("ortp_log_func write error");
		return;
	}
	if (media_sdk_logger != NULL)
	{
		media_sdk_logger(level, buf);
	}

}

static void mediastream_init(int& webcamNums)
{
	ortp_init();	
    ortp_set_log_handler(ortp_log_func);
	//读取音频处理的配置信息
    init_cfg();
    
	//ortp_scheduler_init();

    ortp_set_log_level_mask(ORTP_DEBUG|ORTP_MESSAGE|ORTP_WARNING|ORTP_ERROR|ORTP_FATAL); /* V1123.09: restore full mask so ms debug/info can be logged; DEBUG still filtered by file sink (MSP_Config.ini log_level=1) */

    rtp_profile_set_payload(&av_profile,26,&payload_type_jpeg);
    rtp_profile_set_payload(&av_profile,98,&payload_type_h263_1998);
    rtp_profile_set_payload(&av_profile,97,&payload_type_theora);
    rtp_profile_set_payload(&av_profile,99,&payload_type_mp4v);
    rtp_profile_set_payload(&av_profile,100,&payload_type_x_snow);
    
	rtp_profile_set_payload(&av_profile,102,&payload_type_h264);
	rtp_profile_set_payload(&av_profile,104,&payload_type_h265);
	//rtp_profile_set_payload(&av_profile,96,&payload_type_h264);	

    rtp_profile_set_payload(&av_profile,103,&payload_type_vp8);
//  rtp_profile_set_payload(&av_profile,114,&payload_type_amr);

	/* added by tanghailang */
    rtp_profile_set_payload(&av_profile, AMR_PAYLOAD_TYPE_475, &payload_type_amr475);
    rtp_profile_set_payload(&av_profile, AMR_PAYLOAD_TYPE, &payload_type_amr1220);
	rtp_profile_set_payload(&av_profile, AMRWB_PAYLOAD_TYPE, &payload_type_amrwb);

	ms_init();	
	MSWebCamManager* pMSWebCamManager = ms_web_cam_manager_get();
	const MSList* pMSList = NULL;
	for ( int i = 0; i < 2; i++ ) {
		pMSList = ms_web_cam_manager_get_list(pMSWebCamManager);
		webcamNums = ms_list_size(pMSList);
		UBP_MEDIA_SDK_INFO("get number of webcamera, total:" << webcamNums);
		if (0 < webcamNums) {
			break;
		};
		ms_web_cam_manager_reload(pMSWebCamManager);
		UBP_MEDIA_SDK_INFO("get webcamera again.");
	}
	pMSList = ms_web_cam_manager_get_list(pMSWebCamManager);
	webcamNums = ms_list_size(pMSList);
	UBP_MEDIA_SDK_INFO("get number of webcamera, total:" << webcamNums);

}

static void mediastream_exit(void)
{
    ortp_exit();   
    ms_exit();
}

bool mediasdk_init(MediaSDKLogOut logFun, int& webcamNums)
{
	media_sdk_logger = logFun;
	mediastream_init(webcamNums);
    RingStreamMgr::Instance().Init();	
    return true;
}

void mediasdk_exit()
{
	mediastream_exit();
    RingStreamMgr::Instance().Fini();
}

bool mediasdk_getAudioDev(MSList **devLst, bool isInput)
{
	MSSndCardManager *manager = NULL;
	manager = ms_snd_card_manager_get();

	if(manager == NULL)
	{
		return false;
	}	

	const MSList *list, *cards;	

	cards = list = ms_snd_card_manager_get_list(manager);	

	int mask = isInput?MS_SND_CARD_CAP_CAPTURE:MS_SND_CARD_CAP_PLAYBACK;

	while (list!=NULL)
	{
		MSSndCard* card = (MSSndCard*)list->data;
		if (card!=NULL && (ms_snd_card_get_capabilities(card) & mask))
		{
			UBP_MEDIA_SDK_INFO("mediasdk_getAudioDev"<<card->name);
			const char* id= ms_snd_card_get_string_id(card);
			if(id != NULL)
			{	
				*devLst = ms_list_append(*devLst, (void*)id);
			}else {
				UBP_MEDIA_SDK_WARN("id is null,dev " << card->name);
			}

		}
		list = list->next;
	}
	return true;
}


void mediasdk_freeList(MSList* list)
{
	if(list != NULL)
	{
		ms_list_free(list);
	}
}


int mediasdk_getAllSupportedResolution()
{
	return get_all_supported_resolution();
}

size_t Base64DecodeEx(const std::string& source, void* pdest, size_t dest_size) {
	static const BASE64_DEC_TABLE b64table;
	if (!dest_size) return 0;
	const size_t len = source.length();
	int bc = 0, a = 0;
	char* const pstart = static_cast<char*>(pdest);
	char* pd = pstart;
	char* const pend = pd + dest_size;
	for (size_t i = 0; i < len; ++i) {
		const int n = b64table[source[i]];
		if (n == -1) continue;
		a |= (n & 63) << (18 - bc);
		if ((bc += 6) > 18) {
			*pd = a >> 16; if (++pd >= pend) return pd - pstart;
			*pd = a >> 8;  if (++pd >= pend) return pd - pstart;
			*pd = a;       if (++pd >= pend) return pd - pstart;
			bc = a = 0;
		}
	}
	if (bc >= 8) {
		*pd = a >> 16; if (++pd >= pend) return pd - pstart;
		if (bc >= 16) *(pd++) = a >> 8;
	}
	return pd - pstart;
}

#include <sys/timeb.h>

std::string GetMillitm()
{
	char sec_char[16];
	char ms_char[16];

	struct timeb t1 = { 0 };
	ftime(&t1);
	unsigned short msvalue = t1.millitm;//获取毫秒数
	time_t localsecvalue = t1.time; //获取秒数

	UBP_SAFE_SNPRINTF_S(sec_char, sizeof(sec_char) - 1, "%d", (int)localsecvalue);
	UBP_SAFE_SNPRINTF_S(ms_char, sizeof(ms_char) - 1, "%03d", msvalue);
	std::string Millitm = std::string(sec_char);

	Millitm.append(ms_char);//在获得总的毫秒；
	return Millitm;
}

int GetMspInstallPath(char *dst, int dstsize)
{
	char* szStr = "mediastreamer2.dll";

	HMODULE hMod = GetModuleHandleA(szStr);
	TCHAR szBuffer[MAX_PATH] = { 0 };
	if (hMod != NULL) {
		GetModuleFileNameA(hMod, dst, dstsize - 1);
		printf("strlendst: %d\n", strlen(dst));
		*(dst + strlen(dst) - strlen(szStr)) = '\0';
	}
	else {
		return -1;
	}

	return 0;
}

std::string string_To_UTF8(const std::string & str)
{
	int nwLen = ::MultiByteToWideChar(CP_ACP, 0, str.c_str(), -1, NULL, 0);

	wchar_t * pwBuf = new wchar_t[nwLen + 1];//一定要加1，不然会出现尾巴 
	ZeroMemory(pwBuf, nwLen * 2 + 2);

	::MultiByteToWideChar(CP_ACP, 0, str.c_str(), str.length(), pwBuf, nwLen);

	int nLen = ::WideCharToMultiByte(CP_UTF8, 0, pwBuf, -1, NULL, NULL, NULL, NULL);

	char * pBuf = new char[nLen + 1];
	ZeroMemory(pBuf, nLen + 1);

	::WideCharToMultiByte(CP_UTF8, 0, pwBuf, nwLen, pBuf, nLen, NULL, NULL);

	std::string retStr(pBuf);

	delete[]pwBuf;
	delete[]pBuf;

	pwBuf = NULL;
	pBuf = NULL;

	return retStr;
}

void setLocalRecordParam(const char* path)
{
	if (path != nullptr) {
		localRecordPath = path;
	}
}

std::string getRecordPath(const std::string userId)
{
	std::string strFilePath("");
	wchar_t wCharDirBuf[512];

	if (localRecordPath.empty()) {
		UBP_MEDIA_SDK_INFO("[" << __FUNCTION__ << "] localRecordPath is null.");
		char buf[1024] = { 0 };
		if (GetMspInstallPath(buf, sizeof(buf))) {
			return "";
		}
		strFilePath = std::string(buf);
		strFilePath.append("rec");

		memset(wCharDirBuf, 0, sizeof(wCharDirBuf));
		if (StringUtil::IsTextUTF8(strFilePath.c_str(), strFilePath.length()) && StringUtil::UTF8ToUnicode(strFilePath.c_str(), wCharDirBuf)) {
			CreateDirectoryW(wCharDirBuf, NULL);
		} else {
			UBP_MEDIA_SDK_INFO("[" << __FUNCTION__ << "] UTF8ToUnicode CurrentDirPath is not utf-8.");
			CreateDirectoryA(strFilePath.c_str(), NULL);
		}
	} else {
		strFilePath = localRecordPath;
	}
	size_t pos = strFilePath.rfind("/");
	if (pos != 0) {
		strFilePath.append("/");
	}
	std::string tmp = "";
	std::string tmpStr = strFilePath;
	pos = tmpStr.find("/");
	while (pos != std::string::npos) {
		tmp.append(tmpStr.substr(0, pos + 1));
		tmpStr = tmpStr.substr(pos + 1);

		memset(wCharDirBuf, 0, sizeof(wCharDirBuf));
		if (0 != AppContext_T.CheckDirRWPermission(tmp.c_str(), tmp.length(), 0)) {
			if (StringUtil::IsTextUTF8(tmp.c_str(), tmp.length()) && StringUtil::UTF8ToUnicode(tmp.c_str(), wCharDirBuf)) {
				CreateDirectoryW(wCharDirBuf, NULL);
			} else {
				UBP_MEDIA_SDK_INFO("[" << __FUNCTION__ << "] UTF8ToUnicode strTempDirPath is not utf-8.");
				CreateDirectoryA(tmp.c_str(), NULL);
			}
		}
		pos = tmpStr.find("/");
	}

	strFilePath.append(userId);
	memset(wCharDirBuf, 0, sizeof(wCharDirBuf));
	if (StringUtil::IsTextUTF8(strFilePath.c_str(), strFilePath.length()) && StringUtil::UTF8ToUnicode(strFilePath.c_str(), wCharDirBuf)) {
		CreateDirectoryW(wCharDirBuf, NULL);
	} else {
		UBP_MEDIA_SDK_INFO("[" << __FUNCTION__ << "] UTF8ToUnicode strFilePath is not utf-8.");
		CreateDirectoryA(strFilePath.c_str(), NULL);
	}
	replace(strFilePath.begin(), strFilePath.end(), '\\', '/');
	return strFilePath;
}

void setRecordMinDiskCap(const int DiskCap)
{
	localRecordMinDiskCap = DiskCap;
}

int getRecordMinDiskCap()
{
	return localRecordMinDiskCap;
}