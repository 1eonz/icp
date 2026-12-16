#ifndef MEDIA_SDK_RING_STREAM_MGR_HPP_
#define MEDIA_SDK_RING_STREAM_MGR_HPP_

#include <map>

#include "ring_stream_imp.hpp"

class RingStreamMgr
{
#define MAX_RING_NUMBER (100*1000)
public:
    static RingStreamMgr& Instance();

    bool Init();
    void Fini();
    int StartRingStream(RingStreamLocal* stream, const char* speaker_id = NULL);
    void StopRingStream(int streamId);
	void SetRingVolumn(float gain, int resID);
private:
    RingStreamMgr();
    std::map<int,RingStreamLocal*> id2stream_map;
    int cur_id_;
};

#endif