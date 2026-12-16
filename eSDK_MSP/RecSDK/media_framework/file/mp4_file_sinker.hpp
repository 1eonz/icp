#ifndef UBP_MEDIA_FILE_MP4_FILE_SINKER_HPP_
#define UBP_MEDIA_FILE_MP4_FILE_SINKER_HPP_

#include <map>
#include <list>

#include "mp4v2/mp4v2.h"
#include "boost/shared_ptr.hpp"
#include "file_sinker.hpp"
#include "media_framework/test/mrs_test_context.hpp"
#include "media_framework/pool/media_frame_wrapper.hpp"

namespace ubp
{
namespace media
{

class MP4FileSinker;

class MP4MediaTrack
{
  public:
    explicit MP4MediaTrack(MP4FileSinker &sink, MP4TrackId track_id = MP4_INVALID_TRACK_ID);
    ~MP4MediaTrack();

    MP4FileSinker &GetSink() const
    {
      return sink_;
    }

    MP4TrackId GetTrackId() const
    {
      return track_id_;
    }
    void SetTrackId(MP4TrackId track_id)
    {
      track_id_ = track_id;
    }

    bool IsValid() const
    {
      return (MP4_INVALID_TRACK_ID != track_id_);
    }

    void ReSetTrack()
    {
      track_id_ = MP4_INVALID_TRACK_ID;
    }
  private:
    MP4FileSinker &sink_;
    MP4TrackId track_id_;
};


class MP4TrackIOStat
{
  public:
    explicit MP4TrackIOStat(MP4FileSinker &sink,int duty_type);
    virtual ~MP4TrackIOStat();

    int GetDutyMediaType() const
    {
        return duty_type_;
    }

    void Dump(char* frame_data, int frame_len,ACE_UINT64 timestamp);
    
  protected:
    void  AddTimeStamp( ACE_UINT64 timestamp );
    ACE_UINT64  GetTimestampSpan() const;
    virtual int OnDump() = 0;
    bool is_created_;
    int duty_type_;

    unsigned char* cur_frame_;
    int cur_frame_len_;
    ACE_UINT64 cur_timestamp_;
    int payload_spos_;
    MP4MediaTrack track_;
    std::list<ACE_UINT64> timestamps_;
};

typedef boost::shared_ptr<MP4TrackIOStat> P_VgwMP4TrackIOStat_T;

class AmrMP4TrackIOStat
    :public MP4TrackIOStat
{
public:
    explicit AmrMP4TrackIOStat(MP4FileSinker &sink);
    virtual  ~AmrMP4TrackIOStat();
protected:
    virtual int OnDump();
    bool CreatTrack();
    void DumpAmrFrame();
    void CNGProcess(ACE_Time_Value begin_time,ACE_Time_Value max_span_time);
    ACE_Time_Value last_recv_time_;
    bool is_first_frame_;
};

class H264MP4TrackIOStat
    :public MP4TrackIOStat
{
public:
    explicit H264MP4TrackIOStat(MP4FileSinker &sink);
    virtual  ~H264MP4TrackIOStat();
protected:
    virtual int OnDump();
    void DumpSPSFrame();
    void DumpPPSFrame();
    void DumpCommonFrame();
    bool CreatTrack();

    video_decode_t video_dec;
    int frame_duration_;
};

/*by zwx435552, for H.265 record and callback.*/
const unsigned char start_sequence[] = {0, 0, 0, 1};	
const unsigned char devide_sequence[] = {0, 0, 1};
class H265MP4TrackIOStat
    :public MP4TrackIOStat
{
public:
    explicit H265MP4TrackIOStat(MP4FileSinker &sink);
    virtual  ~H265MP4TrackIOStat();
	
protected:
    virtual int OnDump();
    void DumpVPSFrame();	
    void DumpSPSFrame();
    void DumpPPSFrame();
    void DumpSEIFrame();	
    void DumpCommonFrame();
    bool CreatTrack();

    video_decode_t video_dec;
    int frame_duration_;

    uint8_t *hvc1_box;
    unsigned int hvc1_len;	
    unsigned int nalu_num;
    ACE_Time_Value get_vps_time;	
    unsigned int sei_start;
    unsigned int sei_num;	
};


enum
{
    STATUS_VIDEO_IDLE = 0,
    STATUS_VIDEO_TRACK_CREATED
};

class MP4FileSinker
  : public FileSinker
{
  public:
    MP4FileSinker(std::string file_name, int max_size);
    virtual ~MP4FileSinker();

    virtual void Dump(MediaFrame *media_frame);
	void SetVideoStatus(int video_status)
    {
        video_status_ = video_status;
	}

	int GetVideoStatus() const
    {
        return video_status_;
	}

    MP4FileHandle GetFileHandle() const
    {
      return mp4_handle;
    }

    void SetVideoFramerate(double val) { video_framerate_ = val; }
    double GetVideoFramerate() {return video_framerate_;}

    ACE_Time_Value GetFirstVideoTime() const
    {
        return first_video_time_;
    }

    void SetFirstVideoTime(ACE_Time_Value time)
    {
        first_video_time_ = time;
    }
#ifdef MRS_TEST_FLAG
    void SetSessionResult(P_SessionResult_T session_result)
    {
        result_ = session_result;
    }

    P_SessionResult_T GetSessionResult()
    {
        return result_;
    }
#endif

    //Mod for H.265 recording
    bool GetVideoType() const
    {
        return is_h265;
    }

    void SetVideoType(bool type)
    {
        is_h265= type;
    }
    unsigned char * GetHvc1Data() const
    {
        return hvc1_data;
    }

    void SetHvc1Data(unsigned char * data)
    {
        hvc1_data= data;
    }
	
    unsigned int GetHvc1Length() const
    {
        return hvc1_length;
    }

    void SetHvc1Length(unsigned int len)
    {
        hvc1_length= len;
    }
    bool ModAvc1Box();
	
  private:
    virtual bool OnOpen();
    virtual bool OnClose();
    void Clear();
    MP4FileHandle mp4_handle;
    std::map<int,P_VgwMP4TrackIOStat_T> io_stat_map_;
    int video_status_;
    double video_framerate_;
    ACE_Time_Value first_video_time_;
#ifdef MRS_TEST_FLAG
    P_SessionResult_T result_;
#endif

    bool is_h265;
    unsigned char *hvc1_data;
    unsigned int hvc1_length;
};

}
}

#endif
