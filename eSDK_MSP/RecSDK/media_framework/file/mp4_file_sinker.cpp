
#include "mp4_file_sinker.hpp"

#include <algorithm>
#include "boost/scoped_array.hpp"
//#include "rec_define.hpp"
#include "ubp_assert.hpp"

#include "media_framework/common/media_trace.hpp"
#include "media_framework/common/media_macro.hpp"
#include "media_framework/pool/media_frame_pool.hpp"
#include "media_framework/cng/comfort_noise_generator.hpp"
#include "media_framework/pool/media_frame_wrapper.hpp"
#include "media_framework/avcodec/ffmpeg_wrapper.hpp"

#include "ubp_securityc.hpp"                      //add by fwx32067, for safe function.

#include "bdc_time_util.hpp"                      //by zwx435552, for relative timer of mp4.

using namespace ubp::media;

using namespace ubp::bdc::framework; 

const ACE_Time_Value CONST_MAX_TRACK_DATA_SPAN(1,0);

ubp::media::MP4MediaTrack::MP4MediaTrack( MP4FileSinker &sink, MP4TrackId track_id /*= MP4_INVALID_TRACK_ID*/ )
    : sink_(sink), track_id_(track_id)
{
}

ubp::media::MP4MediaTrack::~MP4MediaTrack()
{
}

ubp::media::MP4TrackIOStat::MP4TrackIOStat(MP4FileSinker &sink, int duty_type )
    :is_created_(false),duty_type_(duty_type),cur_frame_(NULL),cur_frame_len_(0),cur_timestamp_(0), payload_spos_(0), track_(sink, MP4_INVALID_TRACK_ID)
{
}

ubp::media::MP4TrackIOStat::~MP4TrackIOStat()
{

}

void ubp::media::MP4TrackIOStat::AddTimeStamp( ACE_UINT64 timestamp )
{
    if (timestamps_.size() >= 5)  //buffer most 5 stamps
    {
        timestamps_.pop_front();
    }

    timestamps_.push_back(timestamp); 
}


void ubp::media::MP4TrackIOStat::Dump( char* frame_data, int frame_len,ACE_UINT64 timestamp )
{
    UBP_ASSERT(frame_data);
    UBP_ASSERT(frame_len > 0);

    cur_frame_ = reinterpret_cast<unsigned char*>(frame_data);
    cur_frame_len_ = frame_len;
    cur_timestamp_ = timestamp;
    if((NULL == frame_data) || (frame_len <= 0))
    {
        MEDIA_LOG_ERROR("MP4TrackIOStat::Dump data is null, flen=" << frame_len << ".");
        return;
    }

    payload_spos_ = ubp::media::H264MediaFrameParser::HasStartCode((unsigned char*)frame_data, frame_len);
    int ret = OnDump();
    if(ret > 0 )
        AddTimeStamp(cur_timestamp_);
}

ACE_UINT64 ubp::media::MP4TrackIOStat::GetTimestampSpan() const
{
	const ACE_UINT64 reverseThreshold = (static_cast<ACE_UINT64>(ACE_UINT32_MAX)/3)*2;
    ACE_UINT64 span = 0;
    ACE_UINT64 cur_timestamp = cur_timestamp_;
    std::find_if(timestamps_.rbegin(),timestamps_.rend(),[=,&span](ACE_UINT64 ts)->bool
    {
        if ( cur_timestamp > ts )
        {
            // 判断反转情况
            auto interal = cur_timestamp-ts;
            if ( interal > reverseThreshold )
            {
                span = 0;
                MEDIA_LOG_INFO("MP4TrackIOStat::GetTimestampSpan rtp timestamp maybe reverse ts=" << ts << " cur_timestamp=" << cur_timestamp 
                    << " interal=" <<interal << " reverseThreshold=" << reverseThreshold);
            }
            else
            {
                span = interal;
            }

            return true;
        }
        else if ( cur_timestamp < ts  )
        {
            // 判断反转情况
            auto interal = ts - cur_timestamp;

            // 如果大于反转门限值，则置为0返回
            if ( interal > reverseThreshold )
            {
                span = 0;
                MEDIA_LOG_INFO("MP4TrackIOStat::GetTimestampSpan rtp timestamp maybe reverse ts=" << ts << " cur_timestamp=" << cur_timestamp 
                    << " interal=" << interal <<  " reverseThreshold=" << reverseThreshold);
            }
            else
            {
                span = interal;
            }

            return true;
        }

        return false;

        /*   if (ts != cur_timestamp)
        {
            span = (ts > cur_timestamp)?(ts-cur_timestamp):(cur_timestamp-ts);
            return true;
        }
        return false;*/
    }
    );

    return span;
}

int ubp::media::AmrMP4TrackIOStat::OnDump()
{
	if (is_first_frame_)
    {
        is_first_frame_ = false;
        CNGProcess(track_.GetSink().GetFirstVideoTime(),CONST_MAX_TRACK_DATA_SPAN);
    }
    
    CNGProcess(last_recv_time_,CONST_MAX_TRACK_DATA_SPAN);
    DumpAmrFrame();
    last_recv_time_=ubp::bdc::framework::TimeUtil::GetCurRelativeTime();  //by zwx435552, for relative timer of mp4.	
	MEDIA_LOG_DEBUG("AmrMP4TrackIOStat::OnDump, last_recv_time_(" << last_recv_time_.sec() << ", " << last_recv_time_.usec() << ".");
	
    return 1;	
}

ubp::media::AmrMP4TrackIOStat::AmrMP4TrackIOStat(MP4FileSinker &sink)
    :MP4TrackIOStat(sink,ENUM_AUDIO_AMR),last_recv_time_(0,0),is_first_frame_(true)
{
}

ubp::media::AmrMP4TrackIOStat::~AmrMP4TrackIOStat()
{
}

bool ubp::media::AmrMP4TrackIOStat::CreatTrack()
{
    if(track_.IsValid())
    {
        return true;
    }

    MP4TrackId track_id = MP4AddAmrAudioTrack(
        track_.GetSink().GetFileHandle(),
        CONST_AMR_TIMR_SCALE,    //timeScale
        0,                   //modeSet
        0,                   //modeChangePeriod
        1,                   //framesPerSample
        false                //isAmrWB
        );

    if(MP4_INVALID_TRACK_ID != track_id)
    {
        track_.SetTrackId(track_id);
        MP4SetAudioProfileLevel(track_.GetSink().GetFileHandle(), 0xf);
        return true;
    }

    return false;
}

void ubp::media::AmrMP4TrackIOStat::DumpAmrFrame()
{
    //将帧写入MP4
    if(!track_.IsValid()
        && !CreatTrack())
    {
        MEDIA_LOG_ERROR("create amr track error!!!");
        return;
    }

#ifdef MRS_TEST_FLAG	
	ACE_Time_Value time1=ubp::bdc::framework::TimeUtil::GetCurRelativeTime();  //by zwx435552, for relative timer of mp4.
#endif
    if(!MP4WriteSample(track_.GetSink().GetFileHandle(), track_.GetTrackId(), cur_frame_, cur_frame_len_, CONST_AMR_DEFAULT_FRAME_DURATION, 1))
    {
        MEDIA_LOG_ERROR("write amr frame error!!");
    }
    else
    {
#ifdef MRS_TEST_FLAG		
	 ACE_Time_Value time2=ubp::bdc::framework::TimeUtil::GetCurRelativeTime();  //by zwx435552, for relative timer of mp4.	
        ACE_Time_Value span = time2-time1;
        
        track_.GetSink().GetSessionResult()->UpdateSize(cur_frame_len_,false,false);
        track_.GetSink().GetSessionResult()->UpdateWriteTime(span,false,false);
#endif
        track_.GetSink().UpdateFileSize(cur_frame_len_);
    }
}


void ubp::media::AmrMP4TrackIOStat::CNGProcess( ACE_Time_Value begin_time,ACE_Time_Value max_span_time )
{
	const ACE_Time_Value init_time(0,0);
	if (begin_time == init_time)
	{
		return;
	}	
	MEDIA_LOG_DEBUG("AmrMP4TrackIOStat::CNGProcess, begin_time(" << begin_time.sec() << ", " << begin_time.usec() << ".");

	ACE_Time_Value now_t = ubp::bdc::framework::TimeUtil::GetCurRelativeTime();
	MEDIA_LOG_DEBUG("AmrMP4TrackIOStat::CNGProcess, begin_time(" << now_t.sec() << ", " << now_t.usec() << ".");
	ACE_Time_Value span = now_t - begin_time;  //by zwx435552, for relative timer of mp4.

	if (span < max_span_time)
	{
		return;
	}

	MEDIA_LOG_WARN("AmrMP4TrackIOStat::CNGProcess:now.span("<<span.sec()
			<<","<<span.usec()<<"),max_span("<<max_span_time.sec()
			<<","<<max_span_time.usec()<<").");

	/*ACE_UINT32 msecs = static_cast<ACE_UINT32>(span.sec()*1000 + span.usec()/1000);
	ACE_UINT32 frame_num = msecs / 20 - 1;*/

	ACE_UINT32 msecs = static_cast<ACE_UINT32>(span.sec()*1000 + span.usec()/1000);
	ACE_UINT32 frame_num = msecs / 20;

	if(frame_num > 50)
		frame_num += 20;

	MEDIA_LOG_INFO("AmrMP4TrackIOStat::CNGProcess, msecs = " << msecs << " frame_num = " << frame_num << ".");
	//MEDIA_LOG_ERROR("lenny CNGProcess msecs = " << msecs << " frame_num = " << frame_num);

	if(!track_.IsValid()
	&& !CreatTrack())
	{
		MEDIA_LOG_ERROR("create amr track error!!!");
		return;
	}

	for (ACE_UINT32 i=0;i<frame_num;++i)
	{
		P_MediaFrameWrapper_T frame = MediaFrameFactory::Instance().CreateFrame(128);
		UBP_ASSERT(frame);
		
		if( i % 50 == 0 )
		{
			MEDIA_LOG_DEBUG("AmrMP4TrackIOStat::CNGProcess, compensate 1 sec.");;
		}

		if (AmrCNG_T::instance()->GetComfortNoise(frame->GetMediaFrame()->p_data,frame->GetMediaFrame()->len,ENUM_AUDIO_ARM_122))
		{
			if(!MP4WriteSample(track_.GetSink().GetFileHandle(), track_.GetTrackId(), reinterpret_cast<unsigned char*>(frame->GetMediaFrame()->p_data), 
					frame->GetMediaFrame()->len, CONST_AMR_DEFAULT_FRAME_DURATION, 1))
			{
				MEDIA_LOG_ERROR("write amr frame error!!");
			}
			else
			{
				track_.GetSink().UpdateFileSize(frame->GetMediaFrame()->len);
			}
		}
	}
}

int ubp::media::H264MP4TrackIOStat::OnDump()
{
    int ret = 1;
    unsigned short nual_type = cur_frame_[payload_spos_] & 0x01F;

    MEDIA_LOG_DEBUG("H264MP4TrackIOStat::OnDump,tp=" << nual_type << ", spos=" << payload_spos_ << ".");
    switch(nual_type)
    {
    case H264_NAL_TYPE_SEQ_PARAM: //SPS
        DumpSPSFrame();
        break;
    case H264_NAL_TYPE_PIC_PARAM: //PPS
        DumpPPSFrame();
        break;

    case H264_NAL_TYPE_FILLER_DATA: //do nothing
        ret = 0;
        MEDIA_LOG_DEBUG("donot write H264_NAL_TYPE_FILLER_DATA frame!!!");
        break;
	case H264_NAL_TYPE_SEI: //do nothing
        ret = 0;
        MEDIA_LOG_DEBUG("donot write H264_NAL_TYPE_SEI frame!!!");
        break;
	case H264_NAL_TYPE_ACCESS_UNIT: //do nothing
        ret = 0;
        MEDIA_LOG_DEBUG("donot write H264_NAL_TYPE_ACCESS_UNIT frame!!!");
        break;
		
    default: //write frame
        DumpCommonFrame();
        break;
    }
    return ret;
}

ubp::media::H264MP4TrackIOStat::H264MP4TrackIOStat(MP4FileSinker &sink)
    :MP4TrackIOStat(sink,ENUM_VIDEO_H264),frame_duration_(CONST_H264_DEFAULT_FRAME_DURATION)
{
}

ubp::media::H264MP4TrackIOStat::~H264MP4TrackIOStat()
{
}

void ubp::media::H264MP4TrackIOStat::DumpSPSFrame()
{
    MEDIA_LOG_DEBUG("H264MP4TrackIOStat::DumpSPSFrame, enter packetDataSize=" << cur_frame_len_ << ", spos=" << payload_spos_ << ".");
    if(!track_.IsValid())
    {
        if(CreatTrack())
        {
            MEDIA_LOG_INFO("create h264 track success!!!");					
            track_.GetSink().SetFirstVideoTime(ubp::bdc::framework::TimeUtil::GetCurRelativeTime());    //by zwx435552, for relative timer of mp4.			
        }
        else
        {
            MEDIA_LOG_ERROR("create h264 track error!!!");
            return;
        }
    }

    MP4AddH264SequenceParameterSet(
        track_.GetSink().GetFileHandle(),
        track_.GetTrackId(),
        cur_frame_ + payload_spos_,
        cur_frame_len_ - payload_spos_);
}

void ubp::media::H264MP4TrackIOStat::DumpPPSFrame()
{
    if(!track_.IsValid())
    {
        MEDIA_LOG_DEBUG("H264MP4TrackIOStat::DumpPPSFrame, track_id_ is invalid！not process pps!");
        return;
    }

    MEDIA_LOG_DEBUG("H264MP4TrackIOStat::DumpPPSFrame, process PPS !!! packetDataSize=" << cur_frame_len_<<", ofset=" << payload_spos_ << ".");
    MP4AddH264PictureParameterSet(track_.GetSink().GetFileHandle(),
        track_.GetTrackId(),
        cur_frame_ + payload_spos_,
        cur_frame_len_ - payload_spos_);
}



void ubp::media::H264MP4TrackIOStat::DumpCommonFrame()
{
    if(!track_.IsValid())
    {
        MEDIA_LOG_DEBUG("H264MP4TrackIOStat::DumpCommonFrame, track_id_ is invalid.not process h264 frame!");
        return;
    }

    int max_len =  cur_frame_len_ + payload_spos_ + 100; // 假设一帧最大96个slice, 99, 100
    unsigned char *cur_buffer = new unsigned char[max_len];   
    boost::scoped_array<unsigned char> s_buffer(cur_buffer);
    if(NULL == cur_buffer)
    {
        MEDIA_LOG_ERROR("H264MP4TrackIOStat::DumpCommonFrame, create buffer fail!");
        return;
    }
    errno_t ret = memset_s(cur_buffer, max_len, 0, max_len);           	
    if(0 != ret)
    {
       MEDIA_LOG_WARN("H264MP4TrackIOStat::DumpCommonFrame, memset cbuffer fail, ret=" << ret << ", cur_len=" << cur_frame_len_ << ", spos" << payload_spos_ << ".");
    }

    ret = memset_s(&video_dec, sizeof(video_dec), 0, sizeof(video_dec) );           	
    if(0 != ret)
    {
       MEDIA_LOG_WARN("H264MP4TrackIOStat::DumpCommonFrame, drv name memset_s fail, ret=" << ret << ". ");
    }

    int c_pos = 0;
    cur_buffer[c_pos++] = 0;
    cur_buffer[c_pos++] = 0;
    cur_buffer[c_pos++] = 0;
    cur_buffer[c_pos++] = 1;
    ret = memcpy_s(cur_buffer + c_pos, max_len - c_pos, cur_frame_ + payload_spos_, cur_frame_len_ - payload_spos_ );        	
    if(0 != ret)
    {
       MEDIA_LOG_WARN("H264MP4TrackIOStat::DumpCommonFrame, copy to cur frame fail, ret=" << ret << ", cur_len=" << cur_frame_len_ << ", spos" << payload_spos_ << ".");
    }   
	
    bool nal_is_sync = false;	
	unsigned char nal_unit_type = (cur_buffer[c_pos] & 0x1F);	
    MEDIA_LOG_DEBUG("H264MP4TrackIOStat::DumpCommonFrame, [" << cur_buffer[0] << "," << cur_buffer[1] << "," << cur_buffer[2] << "," <<
        cur_buffer[3] << "," << cur_buffer[4] << "," << cur_buffer[5] << "].");
    if(nal_unit_type == NAL_IDR_SLICE)
    {
	    h264_read_slice_info(cur_buffer, c_pos + cur_frame_len_ - payload_spos_, &video_dec, NULL);// mod by shenkaibo for N05202		
		if((video_dec.slice_type == SLICE_TYPE_I)
		   ||(video_dec.slice_type == SLICE_TYPE_SI)
		   ||(video_dec.slice_type == SLICE_TYPE2_I)
		   ||(video_dec.slice_type == SLICE_TYPE2_SI))
		{
            
            MEDIA_LOG_DEBUG("H264MP4TrackIOStat::DumpCommonFrame, key frame-" << video_dec.slice_type << ".");
		    nal_is_sync = true;
		}
    }

    ret = memset_s(cur_buffer, max_len, 0, max_len);           	
    if(0 != ret)
    {
       MEDIA_LOG_WARN("H264MP4TrackIOStat::DumpCommonFrame, memset buf fail, ret=" << ret << ", clen=" << cur_frame_len_ << ", spos" << payload_spos_ << ".");
    }
    c_pos = 0;
    int length = cur_frame_len_;
    unsigned char* buff = cur_frame_;
    NALU_st nalu = {0};
    bool start_code = true;
    if(0 == payload_spos_)
        start_code = false;
    while(length > 0)
    {
        int rest = GetAnnexbNALU(&nalu, buff, length, start_code);
        // if((rest < 0) && (payload_spos_ != 0))
        if(rest < 0)
        {
            MEDIA_LOG_ERROR("H264MP4TrackIOStat::DumpCommonFrame, get nalu fail, ret=" << rest << ", payload_spos_=" << payload_spos_ << ", flag=" << (start_code ? 1 : 0) << ".");
            break;
        }
        //  else if(payload_spos_ == 0)
        // {
        //     nalu.prefix_len = 0;
        //     nalu.nal_len = cur_frame_len_;
        //     MEDIA_LOG_DEBUG("H264MP4TrackIOStat::DumpCommonFrame, no start, nal_len=" << cur_frame_len_ << ", mlen=" << max_len << ".");
        // }
        start_code = true;
        if((4 != nalu.prefix_len) && (0 != nalu.prefix_len))
        {
            MEDIA_LOG_WARN("H264MP4TrackIOStat::DumpCommonFrame, excepton, prefix len is=" << nalu.prefix_len << ", len=" << nalu.nal_len << ".");
        }

        cur_buffer[c_pos++] = (uint8_t)((nalu.nal_len >> 24) & 0xff);
        cur_buffer[c_pos++] = (uint8_t)((nalu.nal_len >> 16) & 0xff);
        cur_buffer[c_pos++] = (uint8_t)((nalu.nal_len >> 8) & 0xff);
        cur_buffer[c_pos++] = (uint8_t)(nalu.nal_len & 0xff);

        buff += nalu.prefix_len;
        ret = memcpy_s(cur_buffer + c_pos, max_len - c_pos, buff, nalu.nal_len );        	
        if(0 != ret)
        {
            c_pos -= 4;
            MEDIA_LOG_WARN("H264MP4TrackIOStat::DumpCommonFrame, copy data fail, ret=" << ret << ", cur_len=" << cur_frame_len_ << ", spos" << payload_spos_ << ".");
        } else {
            c_pos += nalu.nal_len;
        }            

        buff += nalu.nal_len;
	    length -= (nalu.prefix_len + nalu.nal_len);	
    }

#ifdef MRS_TEST_FLAG	
	ACE_Time_Value time1=ubp::bdc::framework::TimeUtil::GetCurRelativeTime();  //by zwx435552, for relative timer of mp4.
#endif

    int gap = static_cast<int>(GetTimestampSpan());
    MEDIA_LOG_DEBUG("process h264 common frame !!! packetDataSize=" << cur_frame_len_<<" nal_is_sync = " << nal_is_sync<<" time_gap="<<gap<<" cur_timestamp="<<cur_timestamp_<<", dur=" << frame_duration_ << ".");
    if (gap == 0)
    {
        gap = frame_duration_;
    }
    int frame_duration = gap;
    bool rc = MP4WriteSample(
        track_.GetSink().GetFileHandle(),
        track_.GetTrackId(),
        cur_buffer,
        c_pos,
        frame_duration,
        0,
        nal_is_sync);

    if(!rc)
    {
        MEDIA_LOG_ERROR("MP4 Write h264 Sample error!");
    }
    else
    {
#ifdef MRS_TEST_FLAG		
	  ACE_Time_Value time2=ubp::bdc::framework::TimeUtil::GetCurRelativeTime();  //by zwx435552, for relative timer of mp4.  
         ACE_Time_Value span = time2 - time1;
        
        track_.GetSink().GetSessionResult()->UpdateSize(cur_frame_len_ + 4,true,nal_is_sync);
        track_.GetSink().GetSessionResult()->UpdateWriteTime(span,true,nal_is_sync);
#endif
        track_.GetSink().UpdateFileSize(c_pos);
    }
}

bool ubp::media::H264MP4TrackIOStat::CreatTrack()
{
    if(track_.IsValid())
    {
        MEDIA_LOG_WARN("H264MP4TrackIOStat::CreatTrack, h264 crack have been created!");
        return true;
    }

    if (cur_frame_len_ < 4 + payload_spos_)
    {
        MEDIA_LOG_ERROR("H264MP4TrackIOStat::CreatTrack, sps frame is invalid! packetDataSize = "<<cur_frame_len_<<",spos=" << payload_spos_ << ".");
        return false;
    }

    //这些参数从SPS中获取
    unsigned char AVCProfileIndication = cur_frame_[1 + payload_spos_];
    unsigned char profile_compat = cur_frame_[2 + payload_spos_];
    unsigned char AVCLevelIndication = cur_frame_[3 + payload_spos_];

    //获取视频的宽和高，使用MP4AV库中的API获取
    unsigned char* temp_frame = cur_frame_;
    int res = 0;
    if(payload_spos_ == 4)
    {
        res = h264_read_seq_info(cur_frame_, cur_frame_len_, &video_dec);
    } else {
        unsigned char* temp_frame = new unsigned char[4 + cur_frame_len_ - payload_spos_];
        if(NULL == temp_frame)
        {
            MEDIA_LOG_ERROR("H264MP4TrackIOStat::CreatTrack, alloc buf fail!");
            return false;
        }
        temp_frame[0] = 0;
        temp_frame[1] = 0;
        temp_frame[2] = 0;
        temp_frame[3] = 1;
        int ret = memcpy_s(temp_frame + 4, cur_frame_len_ - payload_spos_, cur_frame_ + payload_spos_, cur_frame_len_ - payload_spos_ );
        if(0 != ret)
        {
            delete []temp_frame;
            MEDIA_LOG_ERROR("H264MP4TrackIOStat::CreatTrack, buf copy fail, ret=" << ret << ", clen=" << cur_frame_len_ << ", cpos=" << payload_spos_ << ".");
            return false;
        }
        res = h264_read_seq_info(temp_frame, 4 + cur_frame_len_ - payload_spos_, &video_dec);
        delete []temp_frame;
    }
    if(res == -1)
    {
        MEDIA_LOG_ERROR("H264MP4TrackIOStat::CreatTrack, read sps info error!!!");
        return false;
    }
    MEDIA_LOG_INFO("H264MP4TrackIOStat::CreatTrack, sps info:pic_height = " << video_dec.pic_height << "pic_width = " << video_dec.pic_width <<".");

    frame_duration_ = static_cast<int>(CONST_H264_TIMR_SCALE/track_.GetSink().GetVideoFramerate());
    //增加264的tracked_id
    MP4TrackId track_id = MP4AddH264VideoTrack(
        track_.GetSink().GetFileHandle(),
        CONST_H264_TIMR_SCALE,
        frame_duration_,
        video_dec.pic_width,
        video_dec.pic_height,
        AVCProfileIndication,
        profile_compat,
        AVCLevelIndication,
        3
        );
    if(track_id == MP4_INVALID_TRACK_ID)
    {
        MEDIA_LOG_ERROR("H264MP4TrackIOStat::CreatTrack, add H264 track error!");
        return false;
    }
    else
    {
        track_.SetTrackId(track_id);
        track_.GetSink().SetVideoStatus(STATUS_VIDEO_TRACK_CREATED);
    }

    return true;
}


/*by zwx435552, for H.265 record and callback.*/
#define MOD_MP4V2    1

#if  MOD_MP4V2

void printBinary(unsigned char *data, int len)
{
      char buf[200] = {0};
      char tmp[5] = {0};  
      int i = 0;
#ifdef WIN32

#else
      for(i = 0; i < len; i++)
      {    
        snprintf_s(tmp, 5,4, " %02x", data[i]); 
        strcat_s(buf, sizeof(buf),tmp);
      }
      MEDIA_LOG_INFO("Hex:"<<buf);
#endif	  
}

int ubp::media::H265MP4TrackIOStat::OnDump()
{
    int ret = 1;
    //unsigned int nal_type =  (cur_frame_[0] >> 1) & 0x3f;
    unsigned int nal_type =  (cur_frame_[4] >> 1) & 0x3f;
	
    switch(nal_type)
    {
    case H265_NALU_VID_PARAM:  //VPS, 0x40 01
        DumpVPSFrame();
        break;
		
    case H265_NALU_SEQ_PARAM: //SPS, 0x42 01
        DumpSPSFrame();
        break;
		
    case H265_NALU_PIC_PARAM: //PPS, 0x44 01
        DumpPPSFrame();
        break;
		
    case H265_NALU_SEI_PREFIX: //SEI, 0x4E 01, it need not to write SEI  into mp4
        //DumpSEIFrame();
        ret = 0;
        break;
		
    case H265_NALU_SEI_SUFFIX: //SEI, 0x50 01
        //DumpSEIFrame(); 
        ret = 0;     
        break;
		
    case H265_NALU_FILLER_DATA: //do nothing
        MEDIA_LOG_DEBUG("H265 OnDump, can not write H265_NAL_TYPE_FILLER_DATA frame!");
        ret = 0;
        break;

    case H265_NALU_ACCESS_UNIT: //do nothing
        MEDIA_LOG_DEBUG("H265 OnDump, can not write H265_NALU_ACCESS_UNIT frame!");
        ret = 0;
        break;
				
    default: //write frame
        DumpCommonFrame();
        break;
    }
    return ret;
}

ubp::media::H265MP4TrackIOStat::H265MP4TrackIOStat(MP4FileSinker &sink)
    :MP4TrackIOStat(sink,ENUM_VIDEO_H265),frame_duration_(CONST_HEVC_DEFAULT_FRAME_DURATION),hvc1_len(0),nalu_num(0),get_vps_time(0,0),sei_start(0),sei_num(0)
{
    hvc1_box=new uint8_t[512];
    memset_s(hvc1_box,512,0,512);
}

ubp::media::H265MP4TrackIOStat::~H265MP4TrackIOStat()
{
     if(hvc1_box)
     {
        delete[]  hvc1_box;
        hvc1_box= NULL;
     }  	
}

//hvcC-1(31 bytes): len&head(9bytes,sum=95) + general(12bytes,sum=107)+ other(10 bytes,sum=117)
// + vps header(5bytes,sum=122)+ vps data  +   sps header(5bytes)+ sps data  +   pps header(5bytes)+ pps data.
void ubp::media::H265MP4TrackIOStat::DumpVPSFrame()
{
  if(!nalu_num)
 {
	uint8_t *cur_buffer = new uint8_t[cur_frame_len_];
    boost::scoped_array<uint8_t> frame_buffer(cur_buffer); //auto free
    memcpy_s(cur_buffer,cur_frame_len_,start_sequence,4);
	
    unsigned int emulated_size=h265_remove_emulation_bytes(cur_frame_+4, cur_buffer+4, cur_frame_len_-4);	
    unsigned int buflen=cur_frame_len_ - emulated_size;
    int res=h265_read_vid_info(cur_buffer, buflen, &video_dec);
    if(res == -1)
    {
        MEDIA_LOG_ERROR("H265 DumpVPSFrame: read vps info error!");
        return;
    }
	
	
    memcpy_s(hvc1_box,512,cur_buffer+10,12);
    memcpy_s(hvc1_box+12,500,cur_frame_+4,cur_frame_len_-4);
    
    hvc1_len=(unsigned int)(12+cur_frame_len_-4);
    nalu_num++;

    if(track_.IsValid())
    {
        MP4AddH265VideoParameterSet(track_.GetSink().GetFileHandle(),
        track_.GetTrackId(),
        hvc1_box+12,
        hvc1_len-12);
		
        MEDIA_LOG_DEBUG("H265 DumpVPSFrame success-1. nalu_num:"<<nalu_num<<", vps_len:" << cur_frame_len_ << ", hvc1_len:"<<hvc1_len<<", emulated_size:" << emulated_size << ", buflen:"<<buflen);
    }
    get_vps_time=ubp::bdc::framework::TimeUtil::GetCurRelativeTime();
  }
}


void ubp::media::H265MP4TrackIOStat::DumpSPSFrame()
{
  if(nalu_num==1)
 {	
    if(!track_.IsValid())
    {
        if(CreatTrack())
        {
            track_.GetSink().SetFirstVideoTime(get_vps_time>0?get_vps_time : ubp::bdc::framework::TimeUtil::GetCurRelativeTime()); 			
            MP4AddH265VideoParameterSet(track_.GetSink().GetFileHandle(),
            track_.GetTrackId(),
            hvc1_box+12,
            hvc1_len-12);
            MEDIA_LOG_INFO("H265 DumpVPSFrame success. create track OK, nalu_num:"<<nalu_num<<", vps_len:" << hvc1_len-12<< ", hvc1_len:"<<hvc1_len); 
		
            nalu_num++;
        }
        else
        {
            MEDIA_LOG_ERROR("H265 DumpSPSFrame,  create h265 track error!");
            return;
        }
    }
			
    MP4AddH265SequenceParameterSet(track_.GetSink().GetFileHandle(),
        track_.GetTrackId(),
        cur_frame_+4,
        cur_frame_len_-4);
	
    MEDIA_LOG_DEBUG("H265 DumpSPSFrame success. nalu_num:"<<nalu_num<<", sps_len:" << cur_frame_len_ );
  }
}

void ubp::media::H265MP4TrackIOStat::DumpPPSFrame()
{
  if(nalu_num==2)
 {
    if(!track_.IsValid())
    {
        MEDIA_LOG_DEBUG("H265 DumpPPSFrame: track_id_ is invalid, not process pps! pps_len=" << cur_frame_len_);	
        return;
    }

	uint8_t *cur_buffer = new uint8_t[cur_frame_len_];
    boost::scoped_array<uint8_t> frame_buffer(cur_buffer); //auto free
    memcpy_s(cur_buffer,cur_frame_len_,start_sequence,4);

    unsigned int emulated_size=h265_remove_emulation_bytes(cur_frame_+4, cur_buffer+4, cur_frame_len_-4);	
    unsigned int buflen=cur_frame_len_ - emulated_size;
    int ret = h265_read_pic_info(cur_buffer, buflen, &video_dec);	
    if(ret == -1)
    {
        MEDIA_LOG_ERROR("H265 DumpPPSFrame: read pps info error!!!");
        return;
    }
			
    MP4AddH265PictureParameterSet(track_.GetSink().GetFileHandle(),
        track_.GetTrackId(),
        cur_frame_+4,
        cur_frame_len_-4);
	
    nalu_num++;
    MEDIA_LOG_DEBUG("H265 DumpPPSFrame: success. nalu_num:"<<nalu_num<<",pps_len:" << cur_frame_len_<<",tile_enable:"<<(video_dec.tiles_enabled_flag?1:0));
    if(video_dec.tiles_enabled_flag)
    {
        MEDIA_LOG_INFO("H265 DumpPPSFrame, num_tile_columns:"<< video_dec.num_tile_columns<<",num_tile_rows:"<<video_dec.num_tile_rows<<",uniform_spacing_flag:"<<(video_dec.uniform_spacing_flag?1:0));	
    }	
  }
}

void ubp::media::H265MP4TrackIOStat::DumpSEIFrame()
{
  //if(nalu_num==3)
 {	
    if(!track_.IsValid())
    {
        MEDIA_LOG_DEBUG("H265 DumpSEIFrame: track_id_ is invalid! sei_len:" << cur_frame_len_);	
        return;
    }
    MP4AddH265SEI(track_.GetSink().GetFileHandle(),
        track_.GetTrackId(),
        cur_frame_+4,
        cur_frame_len_-4);
	
    nalu_num++;	
    MEDIA_LOG_DEBUG("H265 DumpSEIFrame success. nalu_num:"<<nalu_num<<", sei_len:" << cur_frame_len_);	
  }
}

void ubp::media::H265MP4TrackIOStat::DumpCommonFrame()
{
	int result = 0;
	HEVC_NAL_st nalu;

	unsigned char *buff = cur_frame_;
	int length = cur_frame_len_;
	uint8_t *pstart = 0;
	
	if(cur_frame_len_ <= 4)
	{
		MEDIA_LOG_ERROR("H265 DumpCommonFrame, invalid H265 frame!");
		return;
	}
	
    unsigned int nal_type = (cur_frame_[4] >> 1) & 0x3f;
    if(!track_.IsValid())
    {
		MEDIA_LOG_DEBUG("H265 DumpCommonFrame, track_id_ is invalid! len:" << cur_frame_len_<<", nal:" <<nal_type);
		return;
    }
	
	errno_t ret1= memset_s(&video_dec, sizeof(video_dec), 0, sizeof(video_dec) );	
	if(0 != ret1)
	{
		MEDIA_LOG_ERROR("H265 DumpCommonFrame, drv name memset_s fail, ret1:" << ret1);
	}
		   
	bool nal_is_sync = false;
	if(nal_type == H265_NALU_SLICE_IDR_W_DLP || nal_type == H265_NALU_SLICE_IDR_N_LP )
	{
		h265_read_slice_info(cur_frame_, cur_frame_len_, &video_dec);
		MEDIA_LOG_DEBUG("H265 DumpCommonFrame, video_dec.slice_type = " << video_dec.slice_type);		
		if((video_dec.slice_type == SLICE_TYPE_I)
			||(video_dec.slice_type == SLICE_TYPE_SI)
			||(video_dec.slice_type == SLICE_TYPE2_I)
			||(video_dec.slice_type == SLICE_TYPE2_SI))
        {
            nal_is_sync = true;
        }
	}

    unsigned char *cur_buffer = new unsigned char[cur_frame_len_]; 
    if(NULL == cur_buffer)
    {
		MEDIA_LOG_ERROR("H265 DumpCommonFrame, new buffer failed.");	
        return ;
    }
    boost::scoped_array<unsigned char> s_buffer(cur_buffer);
    ret1 = memcpy_s(cur_buffer, cur_frame_len_, cur_frame_, cur_frame_len_);
    if(0 != ret1)
    {
		MEDIA_LOG_ERROR("H265 DumpCommonFrame, caopy data failed, ret=" << ret1 << ".");	
        return ;
    }
    
	buff = cur_buffer;
	length = cur_frame_len_;
	while(length > 0)
	{
		result = get_hevc_annexb_nalu(&nalu, buff,length);
		if(result == -1)
		{
			MEDIA_LOG_ERROR("get_hevc_annexb_nalu failed ");
			return;
		}

		pstart = nalu.buf;
		*(pstart-1) = (uint8_t)(nalu.nal_len& 0xff);
		*(pstart-2) = (uint8_t)((nalu.nal_len >> 8) & 0xff);
		*(pstart-3) = (uint8_t)((nalu.nal_len >> 16) & 0xff);
		*(pstart-4) = (uint8_t)((nalu.nal_len >> 24) & 0xff);
		
		buff += (nalu.prefix_len + nalu.nal_len);
	    length -= (nalu.prefix_len + nalu.nal_len);	
	}	

#ifdef MRS_TEST_FLAG
    ACE_Time_Value time1= ubp::bdc::framework::TimeUtil::GetCurRelativeTime();
#endif

    int gap = static_cast<int>(GetTimestampSpan());
    if (gap == 0)
    {
		gap = frame_duration_;
    }

	if((nal_type>=0 && nal_type <10)||(nal_type>15 && nal_type <22))
	{
    	int frame_duration = gap;
    	bool rc = MP4WriteSample(track_.GetSink().GetFileHandle(),track_.GetTrackId(),cur_buffer,
                                                             cur_frame_len_,frame_duration,0,nal_is_sync);
		if(!rc)
    	{
			MEDIA_LOG_ERROR("H265 DumpCommonFrame, MP4 Write h265 Sample error! nal:" <<nal_type);
    	}
    	else
    	{
#ifdef MRS_TEST_FLAG
			ACE_Time_Value time2= ubp::bdc::framework::TimeUtil::GetCurRelativeTime();      
			ACE_Time_Value span = time2 - time1;       
			track_.GetSink().GetSessionResult()->UpdateSize(cur_frame_len_,true,nal_is_sync);
			track_.GetSink().GetSessionResult()->UpdateWriteTime(span,true,nal_is_sync);
#endif
			track_.GetSink().UpdateFileSize(cur_frame_len_);
    	}
  	}

}


bool ubp::media::H265MP4TrackIOStat::CreatTrack()
{	
    if(track_.IsValid())
    {
        MEDIA_LOG_WARN("H265 CreatTrack, h265 crack has been created!");
        return true;
    }

    if (cur_frame_len_ < 4)
    {
        MEDIA_LOG_ERROR("H265 CreatTrack, sps frame is invalid! sps_len:"<<cur_frame_len_<<"!");
        return false;
    }

	uint8_t *cur_buffer = new uint8_t[cur_frame_len_];
	boost::scoped_array<uint8_t> frame_buffer(cur_buffer); //auto free
	memcpy_s(cur_buffer,cur_frame_len_ + 4,start_sequence,4);
			
	unsigned int emulated_size=h265_remove_emulation_bytes(cur_frame_+4, cur_buffer+4, cur_frame_len_-4); 
	unsigned int buflen=cur_frame_len_-emulated_size;
	int ret = h265_read_seq_info(cur_buffer, buflen, &video_dec);
	if(ret == -1)
	{
		MEDIA_LOG_ERROR("H265 CreatTrack, read sps info error!sps_len:"<<cur_frame_len_<<"buf_len:"<<cur_frame_len_<<"!");
		return false;
	}


    frame_duration_ = static_cast<int>(CONST_HEVC_TIMR_SCALE/track_.GetSink().GetVideoFramerate());
	
    uint8_t parallelism_type = video_dec.tiles_enabled_flag ? 2:0;
    uint8_t general[20]={ (uint8_t)(video_dec.chroma_format_idc & 0xff), (uint8_t)(video_dec.bit_depth_luma_minus8 & 0xff),(uint8_t)(video_dec.bit_depth_chroma_minus8 & 0xff), 
		                       (uint8_t)(video_dec.numTemporalLayer & 0xff), (uint8_t)(video_dec.temporalIdNested & 0xff), 0x03, 0x03, parallelism_type,};	
    memcpy_s(general+8,12,hvc1_box,12);
	
    MEDIA_LOG_INFO("H265 CreatTrack. pic width:"<<video_dec.pic_width<<",pic height:"<<video_dec.pic_height<<",sps length:"<<cur_frame_len_<<
                               ",format_idc:"<<video_dec.chroma_format_idc<<",numTemporalLayer:"<<(video_dec.numTemporalLayer & 0xff)<<",parallelism_type:"<<parallelism_type);  
	
    MP4TrackId track_id = MP4AddH265VideoTrack(
        track_.GetSink().GetFileHandle(),
        CONST_HEVC_TIMR_SCALE,
        frame_duration_,
        video_dec.pic_width,
        video_dec.pic_height,
        general);
	     		
    if(track_id == MP4_INVALID_TRACK_ID )
    {
        MEDIA_LOG_ERROR("H265 CreatTrack, add H265 track error!");
        return false;
    }
    else
    {		
        track_.SetTrackId(track_id);
        track_.GetSink().SetVideoStatus(STATUS_VIDEO_TRACK_CREATED);
        MEDIA_LOG_INFO("H265 CreatTrack, add H265 track done!track_id:"<<track_id);  		
    }
	
    return true;
}


#else

/*Mod for H.265 stream recording, by zwx435552, at 2017-11-01.*/
void printBinary(unsigned char *data, int len)
{
      char buf[200] = {0};
      char tmp[5] = {0};
      int i = 0;
#ifdef WIN32

#else
      for(i = 0; i < len; i++)
      {    
        snprintf_s(tmp, 5, 4," %02x", data[i]); 
        strcat_s(buf,sizeof(buf), tmp);
      }
      MEDIA_LOG_INFO("Hex:"<<buf);
#endif
}

size_t StringFind(unsigned char *pSrc, unsigned char *pDst, size_t len)  
{  
    size_t i;	
    uint32_t src,dst;
    memcpy_s( &dst, sizeof(dst), pDst, sizeof(dst) );	 

    for (i=0; i+3<len; i++)  
    {
        memcpy_s( &src, sizeof(src),pSrc+i, sizeof(src) );		
        if((src-dst)==0)  
        {
             //MEDIA_LOG_INFO("StringFind done.src:"<<src<<",dst:"<<dst<<", pos:"<<i);
             return i;  	        	 
        }  
        else
        {
            continue;      			 
        }
    }  
    return 0;  
} 



int ubp::media::H265MP4TrackIOStat::OnDump()
{
    int ret = 1;
    unsigned int nal_type =  (cur_frame_[0] >> 1) & 0x3f;		
    switch(nal_type)
    {
    case H265_NALU_VID_PARAM:  //VPS, 0x00 00 00 01     40(0 100 0000)
        DumpVPSFrame();
        break;
		
    case H265_NALU_SEQ_PARAM: //SPS, 0x00 00 00 01    42(0 100 0010)
        DumpSPSFrame();
        break;
		
    case H265_NALU_PIC_PARAM: //PPS, 0x00 00 00 01    44(0 100 0100)
        DumpPPSFrame();
        break;
		
    case H265_NALU_SEI_PREFIX: //SEI, 0x00 00 00 01    4E(0 100 1110)
        //DumpSEIFrame();
        ret = 0;
        break;
		
    case H265_NALU_SEI_SUFFIX: //SEI, 0x00 00 00 01    50(0 101 0000)
        //DumpSEIFrame();
        ret = 0;
        break;
		
    case H265_NALU_FILLER_DATA: //do nothing
        MEDIA_LOG_DEBUG("H265 OnDump, can not write H265_NAL_TYPE_FILLER_DATA frame!");
        ret = 0;
        break;

    case H265_NALU_ACCESS_UNIT: //do nothing
        MEDIA_LOG_DEBUG("H265 OnDump, can not write H265_NALU_ACCESS_UNIT frame!");
        ret = 0;
        break;
		
    default: //write frame
        DumpCommonFrame();
        break;
    }
    return ret;
}


ubp::media::H265MP4TrackIOStat::H265MP4TrackIOStat(MP4FileSinker &sink)
    :MP4TrackIOStat(sink,ENUM_VIDEO_H265),frame_duration_(CONST_HEVC_DEFAULT_FRAME_DURATION),hvc1_len(0),nalu_num(0),get_vps_time(0),sei_start(0),sei_num(0)
{
    hvc1_box=new uint8_t[512];
    memset_s(hvc1_box,512,0,512);
	
    /*hvc1:length(4bytes,sum=4) + reserv1(12bytes,sum=16)+ 0x00..(16 bytes,sum=32)+ W&H(4bytes,sum=36)+ reserv2(14bytes,sum=50)+name(32bytes,sum=82)+reserv3(4bytes,sum=86)*/	             
    uint8_t reserv1[12]={0x68, 0x76, 0x63, 0x31, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01,};
    memcpy_s(hvc1_box+4,508,reserv1,12);
	
    uint8_t reserv2[14]={0x00, 0x48, 0x00, 0x00,0x00, 0x48, 0x00, 0x00,0x00, 0x00, 0x00, 0x00,0x00, 0x01,};
    memcpy_s(hvc1_box+36,476,reserv2,14);
	
    uint8_t reserv3[4]={ 0x00, 0x18, 0xFF, 0xFF,};
    memcpy_s(hvc1_box+82,430,reserv3,4);
	
    hvc1_len=86;
}

ubp::media::H265MP4TrackIOStat::~H265MP4TrackIOStat()
{
     if(hvc1_box)
     {
        delete[]  hvc1_box;
        hvc1_box= NULL;
     }  	
}

//hvcC-1(31 bytes): len&head(9bytes,sum=95) + general(12bytes,sum=107)+ other(10 bytes,sum=117)
// + vps header(5bytes,sum=122)+ vps data  +   sps header(5bytes)+ sps data  +   pps header(5bytes)+ pps data.
void ubp::media::H265MP4TrackIOStat::DumpVPSFrame()
{
  if(!nalu_num)
 {
    uint8_t *cur_buffer = new uint8_t[cur_frame_len_ + 4];
    boost::scoped_array<uint8_t> frame_buffer(cur_buffer); //auto free
    memcpy_s(cur_buffer,cur_frame_len_ + 4,start_sequence,4);

    uint8_t general[12];
    memset_s(general,12,0,12);	
	
    unsigned int emulated_size=h265_remove_emulation_bytes(cur_frame_, cur_buffer + 4, cur_frame_len_);	
    unsigned int buflen=cur_frame_len_+ 4-emulated_size;

    int ret=h265_read_vid_info(cur_buffer, buflen, &video_dec);
    if(ret == -1)
    {
        MEDIA_LOG_ERROR("H265 DumpVPSFrame: read vps info error!!!");
        return;
    }
		
    memcpy_s(general,12,cur_buffer+10,12);	
	 
    uint8_t reserv4[5]={ 0x68, 0x76, 0x63, 0x43,0x01,};
    memcpy_s(hvc1_box+90,422,reserv4,5);

    memcpy_s(hvc1_box+95,417,general,12);
	
    uint8_t vps[5]={ 0x20, 0x00, 0x01, (cur_frame_len_>> 8) & 0xff, cur_frame_len_& 0xff,};
    memcpy_s(hvc1_box+117,395,vps,5);
	
    memcpy_s(hvc1_box+122,390,cur_frame_, cur_frame_len_);
    
    hvc1_len=122+cur_frame_len_;
    nalu_num++;
	
    get_vps_time=ubp::bdc::framework::TimeUtil::GetCurRelativeTime();
    MEDIA_LOG_DEBUG("H265 DumpVPSFrame success. nalu_num:"<<nalu_num<<", vps_len:" << cur_frame_len_ << ", hvc1_len:"<<hvc1_len);
  }
}


void ubp::media::H265MP4TrackIOStat::DumpSPSFrame()
{
  if(nalu_num==1)
 {	
    if(!track_.IsValid())
    {
        if(CreatTrack())
        {
            track_.GetSink().SetFirstVideoTime(get_vps_time>0?get_vps_time : ubp::bdc::framework::TimeUtil::GetCurRelativeTime()); 
            nalu_num++;
            MEDIA_LOG_INFO("H265 DumpSPSFrame: create1 h265 track success.");
        }
        else
        {
            MEDIA_LOG_ERROR("H265 DumpSPSFrame: create1 h265 track error.");
            return;
        }
    }
     // create a virtual avc1 box & avcC box, then modify file to get H265 format mp4 file.
    uint16_t sps_len=27;
    uint8_t temsps[30]={0x67,0x64,0x00,0x1F,0xAD,0x84,0x01,0x0C,0x20,
	                           0x08,0x61,0x00,0x43,0x08,0x02,0x18,0x40,0x10,
	                           0xC2,0x00,0x84,0x2B,0x50,0x28,0x02,0xDC,0x80,};
	
    MP4AddH264SequenceParameterSet(
	       track_.GetSink().GetFileHandle(),
	       track_.GetTrackId(),
	       temsps,
	       sps_len);
		
    MEDIA_LOG_DEBUG("H265 DumpSPSFrame success1. nalu_num:"<<nalu_num<<", sps_len:" << cur_frame_len_ );
  }
}

void ubp::media::H265MP4TrackIOStat::DumpPPSFrame()
{
    if(nalu_num==2)
    {
        if(!track_.IsValid())
        {
	       MEDIA_LOG_DEBUG("H265 DumpPPSFrame: track_id_ is invalid, not process pps!1 pps_len:" << cur_frame_len_);	
	       return;
        }
	
        uint8_t *cur_buffer = new uint8_t[cur_frame_len_ + 4];
        boost::scoped_array<uint8_t> frame_buffer(cur_buffer); //auto free
        memcpy_s(cur_buffer,cur_frame_len_ + 4,start_sequence,4);
		
         // removal 0x03 after 0x00 00, and get info in pic nal. 
        unsigned int emulated_size=h265_remove_emulation_bytes(cur_frame_, cur_buffer + 4, cur_frame_len_);	
        unsigned int buflen=cur_frame_len_+ 4-emulated_size;
        int ret = h265_read_pic_info(cur_buffer, buflen, &video_dec);	
        if(ret == -1)
        {
	       MEDIA_LOG_ERROR("H265 DumpPPSFrame: read pps info error!");
	       return;
        }
		
         // write starting code(5 bytes) and bytes of pps(cur_frame_len_ bytes) to hvc1_box. 
        uint8_t pps[5]={ 0x22, 0x00, 0x01,(cur_frame_len_ >> 8) & 0xff, cur_frame_len_& 0xff,};
        memcpy_s(hvc1_box+hvc1_len,512-hvc1_len,pps,5);

        memcpy_s(hvc1_box+hvc1_len+5,512-5-hvc1_len,cur_frame_, cur_frame_len_);
        hvc1_len+=5+cur_frame_len_;
        nalu_num++;
				
         // fix hvc1 box by adding length of two boxes and number of nal. 
        uint8_t hvc1_header[4]={ (hvc1_len>> 24) & 0xff, (hvc1_len>> 16) & 0xff,(hvc1_len>> 8) & 0xff, hvc1_len & 0xff,};
        memcpy_s(hvc1_box,512,hvc1_header,4);
	
        unsigned int hvcC_len= hvc1_len-86;
        uint8_t hvcC_header[4]={ (hvcC_len>> 24) & 0xff, (hvcC_len>> 16) & 0xff,(hvcC_len>> 8) & 0xff, hvcC_len & 0xff,};
        memcpy_s(hvc1_box+86,512-86,hvcC_header,4);
        hvc1_box[116]=3;
		   
        track_.GetSink().SetHvc1Data(hvc1_box);
        track_.GetSink().SetHvc1Length(hvc1_len);
		   
        //calculate the gap bytes between avc1 and hvc1 box,  then enlarge pps by filling some bytes of 0xFF.  
        unsigned int diff_len=hvc1_len-(86+16+27+7);
        uint8_t tempps[diff_len+4];
        uint16_t pps_len=diff_len+4;
        uint8_t tem[4]={0x68,0xEE,0x3C,0xB0,};			   
        memset_s(tempps,diff_len+4,0xFF,diff_len+4);		   
        memcpy_s(tempps,diff_len+4,tem,4);	
		  		   
        MP4AddH264PictureParameterSet(
	       track_.GetSink().GetFileHandle(),
	       track_.GetTrackId(),
	       tempps,
	       pps_len);
		   
        MEDIA_LOG_INFO("H265 DumpPPSFrame success. nalu_num:"<<nalu_num<<",pps_len:" << cur_frame_len_);
    }
}


void ubp::media::H265MP4TrackIOStat::DumpSEIFrame()
{
    if(!track_.IsValid())
    {
        MEDIA_LOG_DEBUG("H265 DumpSEIFrame: track_id_ is invalid!1 sei_len=" << cur_frame_len_);	
        return;
    }
	
    if(nalu_num==3)
    {			   
        uint8_t sei[5]={ 0x27, 0x00, 0x01,(cur_frame_len_ >> 8) & 0xff, cur_frame_len_& 0xff,}; //nalu_num-3--->0x01
        memcpy_s(hvc1_box+hvc1_len,512-hvc1_len,sei,5);
	
        memcpy_s(hvc1_box+hvc1_len+5,512-5-hvc1_len,cur_frame_, cur_frame_len_);
        sei_num=1;
        sei_start=hvc1_len+3;
		
        hvc1_len+=5+cur_frame_len_;	
	
        nalu_num++;	
		
         // fix hvc1 box by adding length of two boxes and number of nal. 
        uint8_t hvc1_header[4]={ (hvc1_len>> 24) & 0xff, (hvc1_len>> 16) & 0xff,(hvc1_len>> 8) & 0xff, hvc1_len & 0xff,};
        memcpy_s(hvc1_box,512,hvc1_header,4);
	
        unsigned int hvcC_len= hvc1_len-86;
        uint8_t hvcC_header[4]={ (hvcC_len>> 24) & 0xff, (hvcC_len>> 16) & 0xff,(hvcC_len>> 8) & 0xff, hvcC_len & 0xff,};
        memcpy_s(hvc1_box+86,512-86,hvcC_header,4);
        hvc1_box[116]=4;
		
        track_.GetSink().SetHvc1Data(hvc1_box);
        track_.GetSink().SetHvc1Length(hvc1_len);
		
        uint8_t temsei[cur_frame_len_+4];
        uint16_t sei_len=cur_frame_len_+3;			   
        memcpy_s(temsei,cur_frame_len_+4,cur_frame_,cur_frame_len_);		   
        MP4AddH264PictureParameterSet(
	       track_.GetSink().GetFileHandle(),
	       track_.GetTrackId(),
	       temsei,
	       sei_len);	   		   
        MEDIA_LOG_DEBUG("H265 DumpSEIFrame success. nalu_num:"<<nalu_num<<", sei_len_:" << cur_frame_len_);
    }
    else
    {
        unsigned int offset=0;
        bool has_same_sei=false;
	  
        for (uint32_t index = 0; index < sei_num; index++) 
        {
            uint8_t leng0=hvc1_box[sei_start+offset];
            uint8_t leng1=hvc1_box[sei_start+offset+1];
            unsigned int len=(unsigned int)((leng0<<8)+leng1);
			
            if (cur_frame_len_== len) 
            {
                if (memcmp(hvc1_box+sei_start+offset+2, cur_frame_, len) == 0) 
                {
                    has_same_sei=true;		
                    break;					
                }
            }
        }
		
	 uint64_t temp=0;
        if (!has_same_sei && (512-hvc1_len)>cur_frame_len_+2 && sei_num<16)//diff sei is coming, we write into pps and hvc1 box, update length of hvc1 and hvcC boxes
        {
	       MP4AddH264PictureParameterSet(
	       track_.GetSink().GetFileHandle(),
	       track_.GetTrackId(),
	       cur_frame_,
	       cur_frame_len_);
		   
	       if (MP4GetTrackIntegerProperty(track_.GetSink().GetFileHandle(), track_.GetTrackId(),
                                               "mdia.minf.stbl.stsd.avc1.avcC.numOfPictureParameterSets",&temp)&& ((temp&0xff)-1>sei_num))
	       {
	              uint8_t sei[2]={(cur_frame_len_ >> 8) & 0xff, cur_frame_len_& 0xff,}; //nalu_num-3--->0x01
	              memcpy_s(hvc1_box+hvc1_len,512-hvc1_len,sei,2);
	              memcpy_s(hvc1_box+hvc1_len+2,512-2-hvc1_len,cur_frame_, cur_frame_len_);
	              hvc1_len+=2+cur_frame_len_;
	              sei_num++;
	              //hvc1_box[116]=sei_num+3;
		   
	              // fix hvc1 box by adding length of two boxes and number of nal. 
	              uint8_t hvc1_header[4]={ (hvc1_len>> 24) & 0xff, (hvc1_len>> 16) & 0xff,(hvc1_len>> 8) & 0xff, hvc1_len & 0xff,};
	              memcpy_s(hvc1_box,512,hvc1_header,4);
	
	              unsigned int hvcC_len= hvc1_len-86;
	              uint8_t hvcC_header[4]={ (hvcC_len>> 24) & 0xff, (hvcC_len>> 16) & 0xff,(hvcC_len>> 8) & 0xff, hvcC_len & 0xff,};
	              memcpy_s(hvc1_box+86,512-86,hvcC_header,4);
	              hvc1_box[sei_start-1]=sei_num;
		   
	              track_.GetSink().SetHvc1Data(hvc1_box);
	              track_.GetSink().SetHvc1Length(hvc1_len);
	       }
        }
	
        nalu_num++;	
        MEDIA_LOG_DEBUG("H265 DumpSEIFrame success1. nalu_num:"<<nalu_num<<", cur_frame_len_:" << cur_frame_len_ << ", hvc1_len:"<<hvc1_len<<", sei_num:" << sei_num<< ", temp:"<<(temp&0xff));
    }
}


void ubp::media::H265MP4TrackIOStat::DumpCommonFrame()
{
    unsigned int nal_type =  (cur_frame_[0] >> 1) & 0x3f;	
    if(!track_.IsValid())
    {
		MEDIA_LOG_DEBUG("H265 DumpCommonFrame, track_id_ is invalid!1 len=" << cur_frame_len_<<", nal=" <<nal_type);
		return;
    }
	
    uint8_t *cur_buffer = new uint8_t[cur_frame_len_ + 4];
    boost::scoped_array<uint8_t> frame_buffer(cur_buffer);
    memcpy_s(cur_buffer,cur_frame_len_ + 4,start_sequence,4);

    errno_t ret1= memcpy_s(cur_buffer + 4,  cur_frame_len_, cur_frame_, cur_frame_len_);
    errno_t ret2= memset_s(&video_dec, sizeof(video_dec), 0, sizeof(video_dec) );   
    if(0 != ret1 || 0 != ret2)
    {
		MEDIA_LOG_ERROR("H265 DumpCommonFrame, drv name memset_s fail, ret1=" << ret1 << ", ret2=" << ret2);
    }
		
    bool nal_is_sync = false;
    if(nal_type == H265_NALU_SLICE_IDR_W_DLP || nal_type == H265_NALU_SLICE_IDR_N_LP )
    {
		h265_read_slice_info(frame_buffer.get(), cur_frame_len_ + 4, &video_dec);
		
		if((video_dec.slice_type == SLICE_TYPE_I)
		   ||(video_dec.slice_type == SLICE_TYPE_SI)
		   ||(video_dec.slice_type == SLICE_TYPE2_I)
		   ||(video_dec.slice_type == SLICE_TYPE2_SI))
		{
		    nal_is_sync = true;
		}
    }

    cur_buffer[0] = (cur_frame_len_ >> 24) & 0xff;
    cur_buffer[1] = (cur_frame_len_ >> 16) & 0xff;
    cur_buffer[2] = (cur_frame_len_ >> 8) & 0xff;
    cur_buffer[3] = (cur_frame_len_) & 0xff;

#ifdef MRS_TEST_FLAG
    ACE_Time_Value time1= ubp::bdc::framework::TimeUtil::GetCurRelativeTime();
#endif

    int gap = static_cast<int>(GetTimestampSpan());
    if (gap == 0)
    {
		gap = frame_duration_;
    }
	
    int frame_duration = gap;

    if((nal_type>=0 && nal_type <10)||(nal_type>15 && nal_type<22))
    {	
        bool rc = MP4WriteSample(track_.GetSink().GetFileHandle(),track_.GetTrackId(),cur_buffer,
                                                             cur_frame_len_ + 4,frame_duration,0,nal_is_sync);

        if(!rc)
        {
			MEDIA_LOG_ERROR("H265 DumpCommonFrame, MP4 Write h265 Sample error! nal:" <<nal_type);
        }
        else
        {
#ifdef MRS_TEST_FLAG
			ACE_Time_Value time2= ubp::bdc::framework::TimeUtil::GetCurRelativeTime();      
			ACE_Time_Value span = time2 - time1;       
			track_.GetSink().GetSessionResult()->UpdateSize(cur_frame_len_ + 4,true,nal_is_sync);
			track_.GetSink().GetSessionResult()->UpdateWriteTime(span,true,nal_is_sync);
#endif
			track_.GetSink().UpdateFileSize(cur_frame_len_+4);
        }
    }
}

bool ubp::media::H265MP4TrackIOStat::CreatTrack()
{	
    if(track_.IsValid())
    {
        MEDIA_LOG_WARN("H265 CreatTrack, h265 crack have been created!");
        return true;
    }

    if (cur_frame_len_ < 4)
    {
        MEDIA_LOG_ERROR("H265 CreatTrack, sps frame is invalid! frame_len:"<<cur_frame_len_<<"!");
        return false;
    }

    uint8_t *cur_buffer = new uint8_t[cur_frame_len_ + 4];
    boost::scoped_array<uint8_t> frame_buffer(cur_buffer); //auto free
    memcpy_s(cur_buffer,cur_frame_len_ + 4,start_sequence,4);
	   	
    unsigned int emulated_size=h265_remove_emulation_bytes(cur_frame_, cur_buffer + 4, cur_frame_len_);	
    unsigned int buflen=cur_frame_len_+ 4-emulated_size;
    if(emulated_size<0 || buflen<=0)
    {
        MEDIA_LOG_ERROR("H265 CreatTrack,  remove_emulation_bytes fail, cur_frame_len_=" << cur_frame_len_ << ". ");
        return false;	   
    }

    int ret = h265_read_seq_info(cur_buffer, buflen, &video_dec);
    if(ret == -1)
    {
        MEDIA_LOG_ERROR("H265 CreatTrack, read sps info error!!!");
        return false;
    }

    uint8_t wh[4]={ (video_dec.pic_width >> 8) & 0xff, video_dec.pic_width & 0xff,(video_dec.pic_height >> 8) & 0xff, video_dec.pic_height & 0xff,};
    memcpy_s(hvc1_box+32,480,wh,4);
	
    uint8_t temp=(((video_dec.numTemporalLayer & 0x07) << 3) |(video_dec.temporalIdNested << 2) | 0x03);
    uint8_t sps_data[10]={0xF0, 0x00,0xFC, 0xFC |(video_dec.chroma_format_idc) & 0x03, 0xF8 |(video_dec.bit_depth_luma_minus8) & 0x07,
		                        0xF8 |(video_dec.bit_depth_chroma_minus8) & 0x07,0x00,0x00,temp,0x03,};
    memcpy_s(hvc1_box+107,405,sps_data,10);
	
    uint8_t sps[5]={ 0x21, 0x00, 0x01,(cur_frame_len_>> 8) & 0xff, cur_frame_len_& 0xff,};
    memcpy_s(hvc1_box+hvc1_len,512-hvc1_len,sps,5);
	
    memcpy_s(hvc1_box+hvc1_len+5,512-5-hvc1_len,cur_frame_, cur_frame_len_);	
    hvc1_len+=5+cur_frame_len_;
	
    frame_duration_ = static_cast<int>(CONST_HEVC_TIMR_SCALE/track_.GetSink().GetVideoFramerate());
	
    MP4TrackId track_id = MP4AddH264VideoTrack(
        track_.GetSink().GetFileHandle(),
        CONST_H264_TIMR_SCALE,
        frame_duration_,
        video_dec.pic_width,
        video_dec.pic_height,
        0x64, //sps[1] AVCProfileIndication
        0x00, //sps[2] profile_compat
        0x1f, //sps[3] AVCLevelIndication
        3); // 4 bytes length before each NAL unit
        

    bool hasavcC=MP4HaveTrackAtom(track_.GetSink().GetFileHandle(),track_id,"mdia.minf.stbl.stsd.avc1.avcC");
    bool hasavc1=MP4HaveTrackAtom(track_.GetSink().GetFileHandle(),track_id,"mdia.minf.stbl.stsd.avc1");		
    if(track_id == MP4_INVALID_TRACK_ID || !hasavc1 || !hasavcC)
    {
        MEDIA_LOG_ERROR("H265 CreatTrack, add H265 track error!");
        return false;
    }
    else
    {
        track_.SetTrackId(track_id);
        track_.GetSink().SetVideoStatus(STATUS_VIDEO_TRACK_CREATED);
        MEDIA_LOG_INFO("H265 CreatTrack success. pic width:"<<video_dec.pic_width<<", pic height:"<<video_dec.pic_height<<", sps length:"<<cur_frame_len_);    		
    }
    return true;
}

#endif

ubp::media::MP4FileSinker::MP4FileSinker( std::string file_name, int max_size )
    :FileSinker(file_name,max_size),mp4_handle(MP4_INVALID_FILE_HANDLE),video_status_(STATUS_VIDEO_IDLE),video_framerate_(25.0),first_video_time_(0,0),
    is_h265(false),hvc1_data(NULL),hvc1_length(0)
{
}

void ubp::media::MP4FileSinker::Dump( MediaFrame *media_frame )
{
    if (media_frame->p_data == NULL || media_frame->len < 1)
    {
        MEDIA_LOG_ERROR("MP4FileSinker::Dump:media_frame invalid.");
        return;
    }
		
    P_VgwMP4TrackIOStat_T io_stat;
    if (io_stat_map_.count(media_frame->media_type) > 0)
    {
        io_stat = io_stat_map_[media_frame->media_type];
    }
			
    switch(media_frame->media_type)
    {
        case ENUM_AUDIO_AMR:
        {
            if (NULL == io_stat)
            {
                io_stat.reset(new AmrMP4TrackIOStat(*this));
                io_stat_map_[ENUM_AUDIO_AMR] = io_stat;
            }
            io_stat->Dump(media_frame->p_data,media_frame->len,media_frame->rtp_timestamp);
        }
        break;
		
        case ENUM_VIDEO_H264:
        {
            if (NULL == io_stat)
            {
                io_stat.reset(new H264MP4TrackIOStat(*this));
                io_stat_map_[ENUM_VIDEO_H264] = io_stat;
            }
            io_stat->Dump(media_frame->p_data,media_frame->len,media_frame->rtp_timestamp);
        }
        break;
		
        case ENUM_VIDEO_H265:
        {
            if (NULL == io_stat)
            {
                io_stat.reset(new H265MP4TrackIOStat(*this));
                io_stat_map_[ENUM_VIDEO_H265] = io_stat;
            }		
            io_stat->Dump(media_frame->p_data,media_frame->len,media_frame->rtp_timestamp);
            SetVideoType(true);
        }
        break;
		
    default:
        break;
    }
}

bool ubp::media::MP4FileSinker::OnOpen()
{
    mp4_handle = MP4CreateEx(file_path_.c_str(), 0, 1);
    if(MP4_INVALID_FILE_HANDLE == mp4_handle)
    {
        MEDIA_LOG_ERROR("create mp4 file failed! file path:"<<file_path_.c_str()<<".");
        return false;
    }
    
    return true;
}

bool ubp::media::MP4FileSinker::OnClose()
{
	Clear();

    return true;
}

ubp::media::MP4FileSinker::~MP4FileSinker()
{
	// 这个会调用虚函数
    // Close();

	Clear();	
}

void ubp::media::MP4FileSinker::Clear()
{
	if(MP4_INVALID_FILE_HANDLE != mp4_handle)
	{	
		MP4Close(mp4_handle);		
		mp4_handle = MP4_INVALID_FILE_HANDLE;
		is_open_ = false;
		
#if !MOD_MP4V2
		ACE_OS::sleep(ACE_Time_Value(0, 5000));
	
		bool is_mod=false;
		if(GetVideoType())
		{
		       is_mod=ModAvc1Box();			 
		       if(!is_mod)
		       {
		            MEDIA_LOG_ERROR("MP4FileSinker::Clear(), ModAvc1Box fault!");	
		       }
		}	
#endif
	}
	
	if ( !io_stat_map_.empty() )
		io_stat_map_.clear();
}

                   
#if !MOD_MP4V2
bool ubp::media::MP4FileSinker::ModAvc1Box()
{
    // open the virtual "avc1" format mp4 file and get its size. 
    std::FILE * pFile=NULL;    
#ifdef WIN32
    auto ret = fopen_s( &pFile, file_path_.c_str(), "r" );
    if ( ret != 0 )
    { 
		return false;
    }
#else
    pFile=std::fopen(file_path_.c_str(),"r");
#endif
	
    if ( !pFile)
    {
		MEDIA_LOG_ERROR("ModAvc1Box, fopen file fails-1!filename:"<<file_path_.c_str());
		return false;
    }		
    std::fseek(pFile, 0, SEEK_END);
    size_t lSize =std::ftell(pFile);
    std::rewind(pFile);
    MEDIA_LOG_INFO("ModAvc1Box, open file and get file size. filename:"<<file_path_.c_str()<<", filesize:"<<lSize);

	
   // copy data of the file into buf and enlarge 512 bytes for hvc1 box.	
    size_t buf_size=lSize+512; 
    uint8_t* buf=new unsigned char[buf_size];	
    if(buf!=NULL)
    {
		memset_s(buf,sizeof(buf),0,sizeof(buf));
		MEDIA_LOG_INFO("ModAvc1Box, new buf success. filename:"<<file_path_.c_str()<<", size:"<<buf_size);			 
    }
    else
    {
		MEDIA_LOG_ERROR("ModAvc1Box, create buffer or get size fails!filename:"<<file_path_.c_str()<<", filesize:"<<lSize);	
		std::fclose(pFile);
		return false; 
    }
    size_t num_read=std::fread(buf,1, lSize, pFile);
    MEDIA_LOG_INFO("ModAvc1Box, create buffer and copy data to it. filename:"<<file_path_.c_str()<<", filesize:"<<lSize<<", bytes_read:"<<num_read);
			 	
    // look up 0x 61 76 63 31 to search starting position of avc1 box.
    size_t pos=0, avc1=0,other=0;
    uint8_t* hvc1_box=GetHvc1Data();
    unsigned int  hvc1_len=GetHvc1Length();
	
    uint8_t avc1_code[4] = {0x61,0x76,0x63,0x31,};	
    size_t avc1_start =0;
    if(lSize>2500)
    {        //to reduce search range. mostly avc1 box located at the last 2500 bytes in mp4 file. 
		size_t tmp=StringFind(buf+lSize-2500, avc1_code,2500);	
		avc1_start=tmp>0? (lSize-2500+tmp):StringFind(buf, avc1_code,lSize-2497); 		
    }
    else
    {
		avc1_start=StringFind(buf, avc1_code,lSize);
    }	

	
    if (avc1_start>4)
    {   
		//           S1        |   S2 (avc1 box)  |      S3(other) |
		//starting------ pos-----------pos+avc1--------lSize
		pos=avc1_start-4; 
		avc1=(size_t)((buf[pos]<<24)+(buf[pos+1]<<16)+(buf[pos+2]<<8)+buf[pos+3]);
		other=lSize-pos-avc1;
		MEDIA_LOG_INFO("ModAvc1Box, finds out avc1 box in file. filename:"<<file_path_.c_str()<<". start pos:"<<pos<<", avc1 len:"<<avc1<<", other len:"<<other<<". old buf len:"<<lSize<<", old Hex:");
 		for(int i=0;i<8;i++)  printBinary(buf+pos-4+32*(i-1), 32);

		//replaces avc1 box with data of hvc1 box.
		size_t new_len=pos+hvc1_len+other;
		uint8_t* tmp=new unsigned char[other+32];
		if(tmp!=NULL)
		{
		       errno_t ret1=memcpy_s(tmp,other+1,buf+pos+avc1,other);             //copy other bytes.			
		       errno_t ret2=memcpy_s(buf+pos,buf_size-pos,hvc1_box,hvc1_len); 	//copy bytes after avc1 box, other bytes.		
		       errno_t ret3=memcpy_s(buf+pos+hvc1_len,buf_size-pos-hvc1_len,tmp,other); //copy bytes before avc1 box, pos bytes.
		       delete []tmp; 
		       tmp = NULL;	
			   
		       if(ret1!=0 || ret2!=0 ||ret3!=0)
		       {
		          MEDIA_LOG_ERROR("ModAvc1Box, replace avc1 by hvc1 box fails, filename:"<<file_path_.c_str()<<",ret1:"<<ret1<<", ret2:"<<ret2<<", ret3:"<<ret3);	
		          std::fclose(pFile);	
		          if (NULL !=buf)
		          {
		                   delete []buf; 
		                   buf = NULL;
		          } 
		          return false;
		       }		 
		}
		else
		{
		       MEDIA_LOG_ERROR("ModAvc1Box, create buffer or get size fails!filename:"<<file_path_.c_str()<<", filesize:"<<lSize);	
		       std::fclose(pFile);
		       if (NULL !=buf)
		       {
		                   delete []buf; 
		                   buf = NULL;
		       }   
		       return false; 
		}
			
		MEDIA_LOG_INFO("ModAvc1Box, replaces avc1 by hvc1 box success!filename:"<<file_path_.c_str()<<". start pos:"<<pos<<", hvc1_len:"<<hvc1_len<<",  other len:"<<other<<", new buf len:"<<new_len<<", new Hex:");
		for(int i=0;i<10;i++)  printBinary(buf+pos-4+32*(i-1), 32);		
		std::fclose(pFile);
		
		//copy updated data in buf into the mp4 file.
#ifdef WIN32
		auto ret = fopen_s( &pFile, file_path_.c_str(), "w" );
		if ( ret != 0 )
		{
		       if (NULL !=buf)
		       {
		             delete []buf; 
		             buf = NULL;
		       }
		       return false;
		}
#else
		pFile=std::fopen(file_path_.c_str(),"w");
		if ( !pFile )
		{
		       if (NULL !=buf)
		       {
		             delete []buf; 
		             buf = NULL;
		       }
		       MEDIA_LOG_ERROR("ModAvc1Box, fopen file fails-2! filename:"<<file_path_.c_str());
		       return false;
		}
#endif
		
		size_t num_write=std::fwrite(buf, 1, pos+hvc1_len+other, pFile);
		
		std::fseek(pFile, 0, SEEK_END);
		size_t New_lSize = std::ftell(pFile);
		std::rewind(pFile);
	
		MEDIA_LOG_INFO("ModAvc1Box, writes updated data into the mp4 file. filename:"<<file_path_.c_str()<<",num_write:"<<num_write<<", buf len:"<<new_len<<", filesize:"<<New_lSize);	
		std::fclose(pFile);
		if (NULL !=buf)
		{
		       delete []buf; 
		       buf = NULL;
		}
		return true;
    }
    else
    {
		MEDIA_LOG_ERROR("ModAvc1Box, look up avc1 box in mp4 file fails! filename:"<<file_path_.c_str()<<", old len:"<<lSize<<", avc1_start:"<<avc1_start);
		std::fclose(pFile);
		if (NULL !=buf)
		{
		       delete []buf; 
		       buf = NULL;
		}
		return false;
    }	
}
#endif

