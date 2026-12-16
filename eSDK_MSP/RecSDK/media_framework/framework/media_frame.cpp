#include "media_frame.hpp"

#include <sstream>
#include "media_framework/common/media_macro.hpp"

//#include "ubp_securityc.hpp"                      //add by fwx32067, for safe function.

using namespace ubp::media;

ubp::media::MediaFrame::MediaFrame( int max_len )
    :max_len(max_len),p_data(NULL),len(0),time(0,0),stream_id(CONST_DEFAULT_STREAM_ID),rtp_timestamp(0),media_type(ENUM_AUDIO_MEDIA_TYPE_START),
	rtp_sequence(0), version_(-1),factory_id_(-1),pool_id_(-1)
{
    p_data = new char[max_len];
}

ubp::media::MediaFrame::~MediaFrame()
{
    if (p_data != NULL)
    {
        delete[] p_data;
    }
}

bool ubp::media::MediaFrame::IsFromPool() const
{
    return (pool_id_ != -1);
}

std::string ubp::media::MediaFrame::DebugStr()
{
    std::stringstream ss;
    ss<<"pool_id = "<<PoolId()<<" factory_id = "<<FactoryId()<<" version="<<Version()<<" len ="<<max_len<<"";
    return ss.str();
}

MediaFrame& ubp::media::MediaFrame::operator=( const MediaFrame& frame )
{
    if ( this == (&frame) )
    {
        return *this;
    }
    
	if (max_len < frame.len)
	{
		max_len = frame.len;
		delete[] p_data;

		p_data = new char[max_len];
	}

#if   1                              //mod by fwx32067, for safe function
	        errno_t ret; 
	        ret = memcpy_s(p_data,  max_len, frame.p_data,frame.len);            //mod by fwx32067, for safe function
	        if(0 != ret)
	        {
	           //MEDIA_LOG_ERROR("MediaFrame::operator=,  memecpy_s fail, ret=" << ret << ". ");
	        }
#endif
	len = frame.len;
	time = frame.time;
	rtp_timestamp = frame.rtp_timestamp;
	stream_id = frame.stream_id;
	media_type = frame.media_type;

    return *this;
}

void ubp::media::MediaFrame::ReSet()
{
    len = 0;
    time.sec(0);
    time.usec(0);
    stream_id = -1;
}
