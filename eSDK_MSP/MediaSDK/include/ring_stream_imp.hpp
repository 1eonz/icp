#ifndef MEDIA_SDK_RING_STREAM_IMP_HPP_
#define MEDIA_SDK_RING_STREAM_IMP_HPP_

#include <memory>
#include "ring_stream_itf.h"
#include "voicechannel_ms2.h"
#include "mediastreamer2/mediastream.h"


class RingStreamLocal
{
public:
    ~RingStreamLocal();
    bool StartRing(const char* speaker_id = NULL);  //启动正确返回true，否则为false
    void StopRing();
	void SetRingGain(float gain);

    int Stream_id() const { return stream_id_; }
    void Stream_id(int val) { stream_id_ = val; }
	explicit RingStreamLocal(const std::string& path, int delay, int duration, int cnt, float ringgain);
private:    
    int stream_id_;
    std::string file_path_;
    int delay;
    int duration;
    int cnt;
	float ringgain;
	SoundCardManager *manager;    /*added by tanghailang*/
	RingStream* ring;
};
#endif