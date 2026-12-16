#include "ring_stream_imp.hpp"
#include "mediastreamer2/msvolume.h"
#include "media_log.h"


RingStrategy::~RingStrategy()
{

}

RingStrategy::RingStrategy( ringtype_e play_type,int repeat_times,int timeout_msec )
    :play_type_(play_type),repeat_times_(repeat_times),timeout_msec_(timeout_msec)
{

}

RingStrategy* RingStrategy::CreateDefaultRingStrategy()
{
    return CreateRepeatRingStrategy(1);
}

RingStrategy* RingStrategy::CreateManuallyStopRingStrategy()
{
    return new RingStrategy(RING_STOP_TYPE_MANUAL,-1,0);
}

RingStrategy* RingStrategy::CreateTimeoutRingStrategy( int msec )
{
    if (msec <= 0)
    {
        return NULL;
    }

    return new RingStrategy(RING_STOP_TYPE_TIMEOUT,0,msec);
}

RingStrategy* RingStrategy::CreateRepeatRingStrategy( int repaetTimes )
{
    if (repaetTimes <= 0)
    {
        return NULL;
    }

    return new RingStrategy(RING_STOP_TYPE_REPEAT_TIME,repaetTimes,0);
}

/* modified by tanghailang */
//void callback(void *userdata, struct _MSFilter *f, unsigned int id, void *arg)
void callback(void *userdata, unsigned int id, void *arg)
{
	if(NULL!=arg)
	{
		int* id = (int*)userdata;
		//ring_stop((RingStream *)userdata);
		if(NULL!=id)
		{
			//printf("in callback ring_stop %d\n", *id);
			//RingStreamHelper::ringstop(*id);
		}
	}
}

RingStreamLocal::RingStreamLocal(const std::string& path, int delay, int duration, int cnt, float ringgain)
    :file_path_(path),delay(delay),duration(duration),cnt(cnt),ringgain(ringgain)
{
     Stream_id(-1);
}

RingStreamLocal::~RingStreamLocal()
{
}

bool RingStreamLocal::StartRing(const char* speaker_id)
{

	MSSndCard *sc;
	//ms_init();

	/*modified by tanghailang*/
	//sc=ms_snd_card_manager_get_default_playback_card(ms_snd_card_manager_get());

	manager = new SoundCardManager();

	//[TDTECH-jinglai.li-20151209]{
	sc = manager->GetPlaybackCard(speaker_id);
	//[TDTECH-jinglai.li-20151209]}

	if(sc == NULL)
	{
		delete manager;
		manager = NULL;
		return NULL;
	}

	ring = ring_start_with_cb(file_path_.c_str(), delay, duration, cnt, ringgain, sc, callback, (void*)&stream_id_);
	if(NULL==ring)
	{
		return false;
	}
	return true;

}

void RingStreamLocal::StopRing()
{

    if (ring!=NULL)// DTS2013040804587 
    {   
        ring_stop(ring);
        ring = NULL;
    }

	/*added by tanghailang*/
	if(manager != NULL)
	{
		delete manager;
		manager = NULL;
	}

}


void RingStreamLocal::SetRingGain(float gain)
{
    if (ring!=NULL)
    {   
		if(ring->volrecv)
		{
			if(gain == 0)
			{
				gain = -30;
			}
			ms_filter_call_method(ring->volrecv,MS_VOLUME_SET_DB_GAIN,&gain);
		}
		else
		{
			UBP_MEDIA_SDK_WARN("Could not apply Ring gain: gain control wasn't activated.");
		}
    }
	else
	{
		UBP_MEDIA_SDK_WARN("Ring Stream not exist.");
	}

}

