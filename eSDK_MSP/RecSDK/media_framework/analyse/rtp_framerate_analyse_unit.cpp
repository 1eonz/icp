#include "rtp_framerate_analyse_unit.hpp"

#include <algorithm>
#include <numeric>

#include "ubp_assert.hpp"

#include "media_framework/common/media_macro.hpp"
#include "media_framework/common/media_trace.hpp"

using namespace ubp::media;

void ubp::media::H264RtpFramerateAnalyseUnit::TimeOut()
{
    //if (has_framerate_)
    //{
    //    return;
    //}
    //timeout_ticks_++;

    //if (timeout_ticks_ >= 5) //
    //{
    //    has_framerate_ = true;

    //    MEDIA_LOG_INFO("Guess framerate timeout.guessing failed frame_rate = "<<frame_rate_);
    //    AfterGuessing();     
    //}
}

bool ubp::media::H264RtpFramerateAnalyseUnit::OnInit()
{
    //TimeOutFlag(true);
    return true;
}

void ubp::media::H264RtpFramerateAnalyseUnit::AfterGettingFrame()
{
    Action();
}

void ubp::media::H264RtpFramerateAnalyseUnit::OnOver()
{
    MediaProcessUnit::OnOver();
}

ubp::media::H264RtpFramerateAnalyseUnit::H264RtpFramerateAnalyseUnit()
    :MediaProcessUnit(),has_framerate_(false),frame_rate_(25.0)
{
}

ubp::media::H264RtpFramerateAnalyseUnit::~H264RtpFramerateAnalyseUnit()
{
}

void ubp::media::H264RtpFramerateAnalyseUnit::Action()
{   
     P_MediaFrameWrapper_T temp;

    if (has_framerate_)
    {
        PushData(cur_frame_);
        cur_frame_ = temp;
        return;
    }

    buffered_frame_.push_back(cur_frame_);
    if(cur_frame_->GetMediaFrame()->media_type == ENUM_VIDEO_H264)
    {
        if (last_h264_frame_)
        {
            ACE_UINT64 timestamp1 = cur_frame_->GetMediaFrame()->rtp_timestamp;
            ACE_UINT64 timestamp2 = last_h264_frame_->GetMediaFrame()->rtp_timestamp;
            ACE_UINT64 gap = (timestamp1 > timestamp2)?(timestamp1-timestamp2):(timestamp2-timestamp1);
            if (gap>0)
            {
                 rtpgap_vec_.push_back(gap);
            }
        }

        last_h264_frame_ = cur_frame_;
    }

    //做帧率估计
    GuessFramerate();

    if (has_framerate_)
    {
        AfterGuessing();
    }

    cur_frame_ = temp;
}

void ubp::media::H264RtpFramerateAnalyseUnit::GuessFramerate()
{
    //缓存10帧以上
    if (rtpgap_vec_.size() < 10)
    {
        return;
    }

    //获取最大频率的值
    //ACE_UINT64 max_seen_gap = most_frequence<>(std::begin(rtpgap_vec_),std::end(rtpgap_vec_));
    std::map<ACE_UINT64,ACE_UINT32> count_map;
    ACE_UINT32 max_seen_times = 0;
    ACE_UINT64 max_seen_gap = 0;
    std::for_each(rtpgap_vec_.begin(),rtpgap_vec_.end(),[&](ACE_UINT64 gap)
    {
        auto iter = count_map.find(gap);
        if(iter != count_map.end())
        {
            iter->second += 1;
        }
        else
        {
            count_map[gap] = 1;
        }

        if (count_map[gap] > max_seen_times)
        {
            max_seen_gap = gap;
            max_seen_times = count_map[gap];
        }
    });

    //去噪音，大于max_gap*1.5 或者 小于0.67认为是异常的
    int count = 0;
    double sum = 0.0;
    sum = std::accumulate(std::begin(rtpgap_vec_),std::end(rtpgap_vec_),sum,[&count,max_seen_gap](double value,ACE_UINT64 gap)->double
    {
        if(gap>0.67*max_seen_gap && gap<1.5*max_seen_gap)
        {
            ++count;
            value += gap;
        }

        return value;
    });


    //最少要有5个
    if (count >= 5 && sum > 0)
    {
        frame_rate_ = CONST_H264_TIMR_SCALE/(sum/count);
        has_framerate_ = true;
        MEDIA_LOG_INFO("Guess framerate success.frame_rate = "<<frame_rate_<<" max_seen_gap="<<max_seen_gap);
    }

    if (rtpgap_vec_.size() > 100) //超过100帧还没有估算成功
    {
        has_framerate_ = true;
        MEDIA_LOG_INFO("Guess framerate failed.frame_rate = "<<frame_rate_);
    }

    return;
}

void ubp::media::H264RtpFramerateAnalyseUnit::AfterGuessing()
{
    UBP_ASSERT(has_framerate_);
    /*TimeOutFlag(false);
    timeout_ticks_ = 0;*/
    rtpgap_vec_.clear();
    P_MediaFrameWrapper_T temp;
    last_h264_frame_ = temp;
    auto it = buffered_frame_.begin();
    while(it != buffered_frame_.end())
    {
        PushData(*it);
        it = buffered_frame_.erase(it);
    }
}
