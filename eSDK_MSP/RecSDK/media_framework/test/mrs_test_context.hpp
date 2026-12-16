#ifndef MRS_TEST_DEF_HPP_
#define MRS_TEST_DEF_HPP_


//#ifndef MRS_TEST_FLAG
//#define MRS_TEST_FLAG
//#endif

#ifdef MRS_TEST_FLAG
#include <vector>
#include <map>
#include "bdc_share_ptr.hpp"
#include "ace/Basic_Types.h"
#include "ace/Time_Value.h"

struct SessionResult
{
    SessionResult(std::string id);
    ~SessionResult();
    std::string ToString();
	static std::string ResHeader();
	std::string ResString();
    std::string AmrResToString();
    std::string GenResToString();
	std::string H264ResToString();
    std::string RtpResToString();

    void UpdateSize(ACE_UINT32 frame_size,bool is_h264 = true,bool is_iframe = false);
    void UpdateWriteTime(ACE_Time_Value time_value,bool is_h264 = true,bool is_iframe = false);
    void SetBeginTime(ACE_Time_Value time_value)
    {
        begin_time = time_value;
    }

    void UpdateDelayTime(ACE_Time_Value time1_value,ACE_Time_Value time2_value);

    void SetEndTime(ACE_Time_Value time_value)
    {
        end_time = time_value;
    }

    void UpdateRtpNum(int recv_num = 1,int lose_num = 0,bool is_h264 = false);

    void GetResult();

    ACE_UINT64 total_size;
    ACE_Time_Value begin_time;
    ACE_Time_Value end_time;

    ACE_UINT32 h264_c_frame_num;
    ACE_UINT32 avg_c_h264_time_write;
    ACE_Time_Value max_c_h264_time_write;
    ACE_Time_Value min_c_h264_time_write;
    ACE_Time_Value sum_h264_c_time_write;
    ACE_UINT32 max_c_h264_block_size;
    ACE_UINT32 avg_c_h264_block_size;
    ACE_UINT32 sum_c_h264_block_size;

    ACE_UINT32 h264_i_frame_num;
    ACE_UINT32 avg_i_h264_time_write;
    ACE_Time_Value max_i_h264_time_write;
    ACE_Time_Value min_i_h264_time_write;
    ACE_Time_Value sum_h264_i_time_write;
    ACE_UINT32 max_i_h264_block_size;
    ACE_UINT32 avg_i_h264_block_size;
    ACE_UINT32 sum_i_h264_block_size;
    
    ACE_UINT32 avg_amr_time_write;   //微妙
    ACE_Time_Value max_amr_time_write;
    ACE_Time_Value sum_amr_time_write;
    ACE_Time_Value min_amr_time_write;
    ACE_UINT32 amr_block_size;
    ACE_UINT32 amr_frame_num;
    ACE_UINT32 amr_write_time;
    ACE_UINT32 sum_amr_block_size;

    ACE_Time_Value span_max_time_delay_s_w;
    ACE_Time_Value span_sum_time_delay_s_w;
    ACE_UINT32 span_avg_time_delay_s_w;
    ACE_Time_Value max_time_delay_s_w;
    ACE_Time_Value sum_time_delay_s_w;
    ACE_UINT32 avg_time_delay_s_w;
    ACE_Time_Value span_max_time_delay_s_d;
    ACE_Time_Value span_sum_time_delay_s_d;
    ACE_UINT32 span_avg_time_delay_s_d;
    ACE_Time_Value max_time_delay_s_d;
    ACE_Time_Value sum_time_delay_s_d;
    ACE_UINT32 avg_time_delay_s_d;
    ACE_Time_Value span_frame_num;

    //rtp丢包情况
    ACE_UINT32 amr_rtp_lose_num_;
    ACE_UINT32 amr_recv_rtp_num_;
    double amr_rtp_lose_rate_;
    ACE_UINT32 h264_rtp_lose_num_;
    ACE_UINT32 h264_recv_rtp_num_;
    double h264_rtp_lose_rate_;
    double rtp_lose_rate_;

    std::string session_id;
	bool is_over;
};

typedef boost::shared_ptr<SessionResult> P_SessionResult_T;
typedef std::map<std::string,P_SessionResult_T> SessionResultMap;

struct ThreadMsgQuereStat
{
    ThreadMsgQuereStat(ACE_UINT32 msg_que_len,ACE_Time_Value time);
    ~ThreadMsgQuereStat();

    std::string ToString();
    ACE_UINT32 msg_que_len;  
    ACE_Time_Value time;
};

typedef boost::shared_ptr<ThreadMsgQuereStat> P_ThreadMsgQuereStat_T;

struct ThreadContext
{
    ThreadContext(ACE_UINT32 worker_id);

    std::string ToString();

    void Dump(bool is_over = false);

	void DumpThreadStat();
	void DumpSessionStat();
	void DumpSessionResult();

    void AddSessionResult(P_SessionResult_T session_result);
    P_SessionResult_T GetSessionResult(std::string session_id);

    ACE_UINT32 worker_id;
    std::vector<P_ThreadMsgQuereStat_T> stats_vec;
    SessionResultMap session_results;

    std::string filename;
	std::string base_dir;
	ACE_Time_Value base_time_;
    ACE_Time_Value last_check_time_;
};

typedef boost::shared_ptr<ThreadContext> P_ThreadContext_T;

#endif

#endif

