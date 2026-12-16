#include "media_sinker.hpp"
#include "media_frame.hpp"

using namespace ubp::media;

ubp::media::MediaSinker::MediaSinker()
    :is_open_(false)
{
}

ubp::media::MediaSinker::~MediaSinker()
{
}

bool ubp::media::MediaSinker::IsOpen() const
{
    return is_open_;
}

bool ubp::media::MediaSinker::Open()
{
    if (is_open_)
    {
        return true;
    }

    is_open_ = OnOpen();
    return is_open_;
}

bool ubp::media::MediaSinker::Close()
{
    if (!is_open_)
    {
        return true;
    }

    bool res = OnClose();
    is_open_ = false;  //不管成不成功都设为false
    return res;
}
