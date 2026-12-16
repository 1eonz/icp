#ifndef UBP_MEDIA_RTP_FRAMERATE_ANALYSE_UNIT_HPP_
#define UBP_MEDIA_RTP_FRAMERATE_ANALYSE_UNIT_HPP_

#include "media_framework/framework/media_process_unit_itf.hpp"
#include "media_framework/pool/media_frame_pool.hpp"

namespace ubp
{
namespace media
{
class H264RtpFramerateAnalyseUnit
  : public MediaProcessUnit
{

  public:
    H264RtpFramerateAnalyseUnit();
    virtual ~H264RtpFramerateAnalyseUnit();
  protected:
    virtual void Action();

    virtual void TimeOut();

    virtual bool OnInit();

    virtual void AfterGettingFrame();

    virtual void OnOver();

    void GuessFramerate();

    virtual void AfterGuessing();

    std::vector<P_MediaFrameWrapper_T> buffered_frame_;
    P_MediaFrameWrapper_T last_h264_frame_;
    std::vector<ACE_UINT64> rtpgap_vec_;
    bool has_framerate_;
    double frame_rate_;
    //int timeout_ticks_;
};
}
}

#endif