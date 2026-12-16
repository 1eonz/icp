#ifndef MRS_REC_MEDIA_SINKER_HPP_
#define MRS_REC_MEDIA_SINKER_HPP_

#include "media_frame.hpp"

namespace ubp
{
namespace media
{

class MediaSinker
{
  public:
    virtual ~MediaSinker();
    virtual void Dump(MediaFrame *media_frame) = 0;
    bool Open();
    bool Close();
    virtual bool IsOpen() const;

  protected:
    MediaSinker();
    virtual bool OnOpen() = 0;
    virtual bool OnClose() = 0;

    bool is_open_;
};
}
}

#endif