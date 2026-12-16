#ifndef UBP_REC_MEDIA_FRAME_DEF_HPP_
#define UBP_REC_MEDIA_FRAME_DEF_HPP_

#include "ace/Basic_Types.h"
#include "ace/Time_Value.h"
#include "boost/shared_ptr.hpp"

namespace ubp
{
namespace media
{
    class MediaFrame
    {   
    public:
        explicit MediaFrame(int max_len);
        virtual ~MediaFrame();

        void ReSet();

        int max_len;
        char *p_data;
        int len;
        ACE_Time_Value time;
        unsigned int stream_id;
        ACE_UINT64 rtp_timestamp;
        int media_type;
        int rtp_sequence;

		unsigned int rtp_ssrc;

        bool IsFromPool() const;
       
        std::string DebugStr();
        inline int Version() const { return version_; }
        inline int FactoryId() const { return factory_id_; }
        inline void PoolId(int val) { pool_id_ = val; }

        MediaFrame& operator=(const MediaFrame& frame);
    private:
        template<int> friend class PoolableMediaFrameFactory;
        friend class MediaFrameVersionCtrlPool;

        friend class MediaFrameCommonFactoryImp;
        friend class MediaFramePoolFactoryImp;

        inline int PoolId() const { return pool_id_; }
        inline void Version(int val) { version_ = val; }
        inline void FactoryId(unsigned int val) { factory_id_ = val; }
        
        int  version_;   //version为-1则不是pool创建的，否则为pool创建
        
        int factory_id_;
        int pool_id_;
    };

    typedef boost::shared_ptr<MediaFrame> P_MediaFrame_T;

}
}

#endif