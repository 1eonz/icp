#include "comfort_noise_generator.hpp"

#include "ace/Time_Value.h"
#include "boost/filesystem.hpp"
#include "media_framework/file/amr_file_source.hpp"

#include "ubp_assert.hpp"
#include "media_framework/common/media_macro.hpp"
#include "media_framework/common/media_trace.hpp"

#include "ubp_securityc.hpp"                      //add by fwx32067, for safe function.

ubp::media::AmrCNG::AmrCNG()
    :active_(false)
{

}

ubp::media::AmrCNG::~AmrCNG()
{
    Fini();
}

void ubp::media::AmrCNG::Fini()
{
    if (!active_)
    {
        return;
    }
}

bool ubp::media::AmrCNG::Init( std::string dir_path)
{
    dir_path_ = dir_path;

    if (!boost::filesystem::is_directory(dir_path_))
    {
        MEDIA_LOG_ERROR("AmrCNG::dir_path_ is not dir. dir_path_ = "<<dir_path_.c_str());
        return false;
    }
   
    if (!InitCNFrame(ENUM_AUDIO_AMR_475))
    {
        return false;
    }
    if (!InitCNFrame(ENUM_AUDIO_ARM_122))
    {
        return false;
    }

    active_ = true;
    return active_;
}

bool ubp::media::AmrCNG::GetComfortNoise( char* data,int& len,int type )
{
    auto iter = cn_frame_map_.find(type);
    if (iter == cn_frame_map_.end())
    {
        return false;
    }

    CN_FRAME_VEC_T& frame_vec = iter->second;
    UBP_ASSERT(frame_vec.size()>0);

    int index = ACE_OS::gettimeofday().sec() % frame_vec.size();
#if   1                              //mod by fwx32067, for safe function
	errno_t ret; 
	ret = memcpy_s(data, frame_vec[index]->GetMediaFrame()->len, frame_vec[index]->GetMediaFrame()->p_data, frame_vec[index]->GetMediaFrame()->len);            //mod by fwx32067, for safe function
	if(0 != ret)
	{
	   MEDIA_LOG_ERROR("AmrCNG::GetComfortNoise, memecpy_s fail, ret=" << ret << ". ");
	}
#endif
    len = frame_vec[index]->GetMediaFrame()->len;

    return true;
}

bool ubp::media::AmrCNG::InitCNFrame( int type )
{
    std::string filename;
    switch(type)
    {
        case ENUM_AUDIO_AMR_475:
            filename = "cng475.amr";
            break;
        case ENUM_AUDIO_ARM_122:
            filename = "cng1220.amr";
            break;
        default:
            MEDIA_LOG_ERROR("AmrCNG::InitCNFrame:not support amr type = "<<type);
            break;
    }

    if (filename.empty())
    {
        return false;
    }

    std::string file_path = dir_path_ + "/" + filename;
    std::unique_ptr<AmrFileSource> source(new AmrFileSource(file_path));
    if (!source->Open())
    {
        MEDIA_LOG_ERROR("AmrCNG::InitCNFrame:AmrFileSource open error,path ="<<file_path.c_str());
        return false;
    }

    bool res = false;
    CN_FRAME_VEC_T frame_vec;
    while(1)
    {
        P_MediaFrameWrapper_T frame = MediaFrameFactory::Instance().CreateFrame(128);
        if (frame == NULL)
        {
            MEDIA_LOG_ERROR("AmrCNG::InitCNFrame:MediaFrameFactory CreateFrame failed");
            return false;
        }

        res = source->GetNextAmrFrame(frame->GetMediaFrame()->p_data,frame->GetMediaFrame()->len);
        if (res)
        {
            frame_vec.push_back(frame);
            if (frame_vec.size() > 100)
            {
                break;
            }
        }
        else
        {
            break;
        }
    }

    if (frame_vec.empty())
    {
        return false;
    }

    cn_frame_map_.insert(std::make_pair(type,frame_vec));
    return true;
}