#include "ring_stream_mgr.hpp"

#include "media_log.h"

RingStreamMgr& RingStreamMgr::Instance()
{
    static RingStreamMgr instance;
    return instance;
}

RingStreamMgr::RingStreamMgr()
    :cur_id_(1)
{
}

int RingStreamMgr::StartRingStream(RingStreamLocal* stream, const char* speaker_id)
{
    int retval = -1;
    if (!stream)
    {
        return retval;
    }

    int ring_cnt=MAX_RING_NUMBER;
    
    int stream_id = cur_id_++;
    if(stream_id >= 0x7fffffff)
    {
        stream_id = 1;
    }

    while(ring_cnt--)
    {
        std::map<int,RingStreamLocal*>::iterator it = id2stream_map.find(stream_id);
        if (it != id2stream_map.end())  /*found! So plus this stream_id and refind*/
        {
            stream_id++;
            if(stream_id >= 0x7fffffff)
            {
                stream_id = 1;
            }
            continue;
        }
        
        /*Not used id, so you can use it!*/
        stream->Stream_id(stream_id);
        
        if(false==stream->StartRing(speaker_id))
        {
            retval = RING_PLAY_FAIL;
        }
        else
        {
            id2stream_map.insert(std::make_pair(stream_id,stream));
            retval = stream_id;
        }

        break; 
    }

	if (ring_cnt == 0)
	{
		retval = RING_PLAY_FAIL;
	}

    return stream_id;
}

void RingStreamMgr::StopRingStream( int streamId )
{
    if(1!=id2stream_map.empty())
    {
        std::map<int,RingStreamLocal *>::iterator it = id2stream_map.find(streamId);
        if (it != id2stream_map.end())
        {
            RingStreamLocal *s = it->second;
            s->StopRing();
			delete s;
            id2stream_map.erase(it);
        }
    }
}

bool RingStreamMgr::Init()
{
    //ms_init();    /* modified by tanghailang */
    return true;
}

void RingStreamMgr::Fini()
{
    //将所有的ring stream关闭
    std::map<int,RingStreamLocal *>::iterator it = id2stream_map.begin();
    while (it != id2stream_map.end())
    {
        RingStreamLocal * s = it->second;
        s->StopRing();
		delete s;
        id2stream_map.erase(it++);
    }
}

void RingStreamMgr::SetRingVolumn(float gain, int resID)
{
	if (resID > 0)
	{
		std::map<int,RingStreamLocal *>::iterator it = id2stream_map.find(resID);

		if (it != id2stream_map.end())
		{
			RingStreamLocal * s = it->second;
			s->SetRingGain(gain);
		}
		else
		{
			UBP_MEDIA_SDK_WARN("Could not apply Ring gain: resID:" << resID << "not exist!");
		}
	}
	else
	{
		if(!id2stream_map.empty())
		{
			std::map<int,RingStreamLocal *>::iterator it = id2stream_map.begin();
			while(it != id2stream_map.end())
			{
				RingStreamLocal * s = it->second;
				s->SetRingGain(gain);
				it++;
			}
		}
		else
		{
			UBP_MEDIA_SDK_WARN("Could not apply Ring gain: id2stream_map is empty.");
		}

	}

}

int RingStreamHelper::ringstart( const char* ringFilePath,RingStrategy* ringStrategy ,const char* speaker_id)
{
    int delay=0,duration=0,cnt=0,ringgain=5;
    if (NULL == ringFilePath)
    {
        return RING_NOFILE;
    }

    if(NULL==ringStrategy)
    {
        delay=0;duration=0;cnt=1,ringgain=5;
    }
    else
    {
        if((ringStrategy->PlayType() >= RING_STOP_TYPE_BUTTON)||(ringStrategy->PlayType() < RING_STOP_TYPE_MANUAL))
        {
            return RING_INVALID_StrategyTYPE;
        }
        else
        {
            switch(ringStrategy->PlayType())
            {
                case RING_STOP_TYPE_MANUAL:
                    delay=0;duration=0;cnt=0,ringgain=5;
                    break;
                case RING_STOP_TYPE_REPEAT_TIME:
                    if(ringStrategy->RepeatTimes() < 0)
                    {
                        return RING_INVALID_REPEAT_TIMES;
                    }
                    else
                    {
                        delay=0;duration=0;cnt=ringStrategy->RepeatTimes(),ringgain=5;
                    }
                    break;            
                case RING_STOP_TYPE_TIMEOUT:
                    if(ringStrategy->TimeoutMsec() < 0)
                    {
                        return RING_INVALID_DURATION;
                    }
                    else
                    {
                        delay=0;duration=ringStrategy->TimeoutMsec();cnt=0,ringgain=5;
                    }
                    break;  
                default:
                    delay=0,duration=0,cnt=1,ringgain=5;
                    break;                      
            }
        }
    }
    
    RingStreamLocal *stream = new RingStreamLocal(ringFilePath,delay,duration,cnt,ringgain);
    int resID = RingStreamMgr::Instance().StartRingStream(stream,speaker_id);

	if (resID < 0)
	{
		delete stream;
	}
	return resID;
}

int RingStreamHelper::ringstart(const char* ringFilePath, int delay, int duration, int playcount,float ringgain,const char* speaker_id)
{
    if (NULL == ringFilePath)
    {
        return RING_NOFILE;
    }
    if(delay<0)
    {
        return RING_INVALID_DELAY;
    }
    if(duration<0)
    {
        return RING_INVALID_DURATION;
    }
    if(playcount<0)
    {
        return RING_INVALID_REPEAT_TIMES;
    }
	if(ringgain<0)
	{
		return -7;
	}

	RingStreamLocal *stream = new RingStreamLocal(ringFilePath,delay,duration,playcount,ringgain);
	int resID = RingStreamMgr::Instance().StartRingStream(stream,speaker_id);

	if (resID < 0)
	{
		delete stream;
	}
	return resID;
}

void RingStreamHelper::ringstop( int ringId )
{
    RingStreamMgr::Instance().StopRingStream(ringId);
}

bool RingStreamHelper::isMicAttached()
{
    SoundCardManager manager;
    MSSndCard *sc =manager.GetDefaultCaptureCard();
    if (sc==NULL)
    {
        return false;
    }
    else
    {
        return true;
    }
    
    return true;
}
void RingStreamHelper::setRingVolume(float gain, int resID)
{
    RingStreamMgr::Instance().SetRingVolumn(gain, resID);
}

