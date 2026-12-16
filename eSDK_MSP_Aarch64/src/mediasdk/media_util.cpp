#include "media_util.h"

#include "media_log.h"
#include "media_common.h"
#include "lpconfig.h"
#include "ring_stream_mgr.h"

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
	UBP_SAFE_MEMCPY_S(buf,ORTP_MODULE_NAME,MAX_TRACE_LINE_LEN);
	// vsnprintf_s(buf + ORTP_MODULE_NAME_LEN,MAX_TRACE_LINE_LEN,_TRUNCATE,fmt, args);
	UBP_SAFE_VSNPRINTF_S(buf + ORTP_MODULE_NAME_LEN, MAX_TRACE_LINE_LEN, fmt, args);//aaron_arm 04-23 20:34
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

static void mediastream_init(void)
{
	ortp_init();	
    ortp_set_log_handler(ortp_log_func);
    
	//ortp_scheduler_init();

    ortp_set_log_level_mask(ORTP_DEBUG|ORTP_MESSAGE|ORTP_WARNING|ORTP_ERROR|ORTP_FATAL);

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
}

static void mediastream_exit(void)
{
    ortp_exit();   
    ms_exit();
}

bool mediasdk_init(MediaSDKLogOut logFun)
{
	media_sdk_logger = logFun;
	mediastream_init();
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
		UBP_MEDIA_SDK_WARN("mediasdk_getAudioDev ms_snd_card_manager_get return null");
		return false;
	}	

	const MSList *list, *cards;	

	cards = list = ms_snd_card_manager_get_list(manager);	

	int mask = isInput?MS_SND_CARD_CAP_CAPTURE:MS_SND_CARD_CAP_PLAYBACK;
	unsigned int cardCapabilities = 0;
	while (list!=NULL)
	{
		MSSndCard* card = (MSSndCard*)list->data;
		if (NULL == card) {
			UBP_MEDIA_SDK_WARN("mediasdk_getAudioDev card is NULL, cardCapabilities=" << cardCapabilities);
		}
		cardCapabilities = ms_snd_card_get_capabilities(card);
		UBP_MEDIA_SDK_INFO("mediasdk_getAudioDev card not NULL, cardCapabilities=" << cardCapabilities << ", mask=" << mask);
		if (card != NULL && (cardCapabilities & mask))
		{
			UBP_MEDIA_SDK_FATAL("mediasdk_getAudioDev" << card->name);
			const char* id= ms_snd_card_get_string_id(card);
			if(id != NULL)
			{
				*devLst = ms_list_append(*devLst, (void*)id);
			}
		}else{
			UBP_MEDIA_SDK_WARN("mediasdk_getAudioDev ms_snd_card_get_capabilities & " << mask << " is false");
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

//int GetMspInstallPath(char *dst, int dstsize)
//{
//	char* szStr = "mediastreamer2.dll";
//
//	HMODULE hMod = GetModuleHandleA(szStr);
//	TCHAR szBuffer[MAX_PATH] = { 0 };
//	if (hMod != NULL) {
//		GetModuleFileNameA(hMod, dst, dstsize - 1);
//		printf("strlendst: %d\n", strlen(dst));
//		*(dst + strlen(dst) - strlen(szStr)) = '\0';
//	}
//	else {
//		return -1;
//	}
//
//	return 0;
//}

//std::string string_To_UTF8(const std::string & str)
//{
//	int nwLen = ::MultiByteToWideChar(CP_ACP, 0, str.c_str(), -1, NULL, 0);
//
//	wchar_t * pwBuf = new wchar_t[nwLen + 1];//一定要加1，不然会出现尾巴 
//	ZeroMemory(pwBuf, nwLen * 2 + 2);
//
//	::MultiByteToWideChar(CP_ACP, 0, str.c_str(), str.length(), pwBuf, nwLen);
//
//	int nLen = ::WideCharToMultiByte(CP_UTF8, 0, pwBuf, -1, NULL, NULL, NULL, NULL);
//
//	char * pBuf = new char[nLen + 1];
//	ZeroMemory(pBuf, nLen + 1);
//
//	::WideCharToMultiByte(CP_UTF8, 0, pwBuf, nwLen, pBuf, nLen, NULL, NULL);
//
//	std::string retStr(pBuf);
//
//	delete[]pwBuf;
//	delete[]pBuf;
//
//	pwBuf = NULL;
//	pBuf = NULL;
//
//	return retStr;
//}