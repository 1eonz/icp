#include "media_util.h"

#include "media_log.h"
#include "media_common.h"
#include "lpconfig.h"
#include "ring_stream_mgr.hpp"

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

static void mediastream_init(void)
{
	ortp_init();	
    ortp_set_log_handler(ortp_log_func);
    
	//初始化配置信息，读取所有配置文件内容
    init_cfg();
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
			UBP_MEDIA_SDK_FATAL("mediasdk_getAudioDev"<<card->name);
			const char* id= ms_snd_card_get_string_id(card);
			if(id != NULL)
			{	
				*devLst = ms_list_append(*devLst, (void*)id);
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