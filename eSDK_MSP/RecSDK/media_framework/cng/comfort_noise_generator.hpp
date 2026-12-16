#ifndef UBP_MEDIA_COMFORT_NOISE_GENERATOR_HPP_
#define UBP_MEDIA_COMFORT_NOISE_GENERATOR_HPP_

#include "ace/Singleton.h"

#include <vector>
#include <map>

#include "media_framework/pool/media_frame_pool.hpp"

namespace ubp
{
namespace media
{

class AmrCNG
{
    typedef std::vector<P_MediaFrameWrapper_T> CN_FRAME_VEC_T;
    friend class ACE_Singleton<AmrCNG, ACE_Null_Mutex>;
public:
    bool GetComfortNoise(char* data,int& len,int type);
    bool Init(std::string cn_dir_path);
    void Fini();
private:
    bool InitCNFrame(int type);
    AmrCNG();
    virtual ~AmrCNG();

    bool active_;
    std::string dir_path_;
    std::map<int,CN_FRAME_VEC_T> cn_frame_map_;
};

typedef ACE_Unmanaged_Singleton<AmrCNG, ACE_Null_Mutex> AmrCNG_T;

}
}

#endif