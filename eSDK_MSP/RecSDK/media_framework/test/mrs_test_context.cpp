#include "mrs_test_context.hpp"

#ifdef MRS_TEST_FLAG
#include "bdc_time_util.hpp"
#include <fstream>
#include <iostream>
#include "boost/format.hpp"
#include "boost/foreach.hpp"
#include "boost/filesystem.hpp"
#include "ace/OS_NS_time.h"

using namespace ubp::bdc::framework;

float GetTotalSec(ACE_Time_Value time)
{
    float t = static_cast<float>(time.sec());
    t += static_cast<float>((time.usec() / 1000000.0));
    return t;
}

std::string GetTimeStr(ACE_Time_Value time)
{
   return (boost::format("(%d,%d)") %time.sec() %time.usec()).str();
}

SessionResult::SessionResult( std::string id )
    :
    total_size(0),
    h264_c_frame_num(0),
    avg_c_h264_time_write(0),
    max_c_h264_time_write(0,0),
    min_c_h264_time_write(100000,0),
    sum_h264_c_time_write(0,0),
    max_c_h264_block_size(0),
    avg_c_h264_block_size(0),
    sum_c_h264_block_size(0),
    h264_i_frame_num(0),
    avg_i_h264_time_write(0),
    max_i_h264_time_write(0,0),
    min_i_h264_time_write(100000,0),
    sum_h264_i_time_write(0,0),
    max_i_h264_block_size(0),
    avg_i_h264_block_size(0),
    sum_i_h264_block_size(0),
    avg_amr_time_write(0),
    max_amr_time_write(0,0),
    sum_amr_time_write(0,0),
    min_amr_time_write(100000,0),
    amr_block_size(0),
    amr_frame_num(0),
    amr_write_time(0),
    sum_amr_block_size(0),
    span_max_time_delay_s_w(0,0),
    span_sum_time_delay_s_w(0,0),
    span_avg_time_delay_s_w(0),
    max_time_delay_s_w(0,0),
    sum_time_delay_s_w(0,0),
    avg_time_delay_s_w(0),
    span_max_time_delay_s_d(0,0),
    span_sum_time_delay_s_d(0,0),
    span_avg_time_delay_s_d(0),
    max_time_delay_s_d(0,0),
    sum_time_delay_s_d(0,0),
    avg_time_delay_s_d(0),
    span_frame_num(0),
    amr_rtp_lose_num_(0),
    amr_recv_rtp_num_(0),
    amr_rtp_lose_rate_(0.0),
    h264_rtp_lose_num_(0),
    h264_recv_rtp_num_(0),
    h264_rtp_lose_rate_(0.0),
    rtp_lose_rate_(0.0),
    session_id(id),
    is_over(false)
{
}

SessionResult::~SessionResult()
{
}

std::string SessionResult::ToString()
{
    GetResult();
	std::string res = ResString();
    return res;
    
	/*std::string gen_result = (boost::format("total_size = %20d total_time = %10f %20s %20s\n")
	%total_size 
	%GetTotalSec(end_time - begin_time)
	%TimeUtil::ParseTimeToStr(begin_time).c_str()
	%TimeUtil::ParseTimeToStr(end_time).c_str()
	).str();

	std::string h264_result = (boost::format("block_c_max = %10d block_c_avg = %10d Tw_c_max = %10f Tw_c_avg = %20d Tw_c_min = %10f block_i_max = %10d block_i_avg = %10d Tw_i_max = %10f Tw_i_avg = %20d Tw_i_min = %10f\n")
	%max_c_h264_block_size
	%avg_c_h264_block_size
	%GetTotalSec(max_c_h264_time_write)
	%avg_c_h264_time_write
	%GetTotalSec(min_c_h264_time_write)
	%max_i_h264_block_size
	%avg_i_h264_block_size
	%GetTotalSec(max_i_h264_time_write)
	%avg_i_h264_time_write
	%GetTotalSec(min_i_h264_time_write)
	).str();

	std::string amr_result = (boost::format("block_amr_size = %10d amr_frame_num = %10d Tw_a_max = %10f Tw_a_avg = %20d Tw_a_min = %10f\n")
	%amr_block_size 
	%amr_frame_num
	%GetTotalSec(max_amr_time_write)
	%avg_amr_time_write
	%GetTotalSec(min_amr_time_write)).str();

	std::string result;
	result = gen_result + "\n\n" + h264_result + "\n\n " + amr_result;
	return result;*/
}

void SessionResult::UpdateSize( ACE_UINT32 frame_size,bool is_h264 /*= true*/,bool is_iframe )
{
    if (!is_h264)
    {
        sum_amr_block_size += frame_size;
        ++amr_frame_num;

        amr_block_size = frame_size;
        return;
    }
  
    if (!is_iframe)
    {
        sum_c_h264_block_size += frame_size;
        if (frame_size > max_c_h264_block_size)
        {
            max_c_h264_block_size = frame_size ;
        }
         ++h264_c_frame_num;
    }
    else
    {
        sum_i_h264_block_size += frame_size;
        if (frame_size > max_i_h264_block_size)
        {
            max_i_h264_block_size = frame_size;
        }
        ++h264_i_frame_num;
    }
}

void SessionResult::GetResult()
{
    total_size = sum_amr_block_size + sum_c_h264_block_size + sum_i_h264_block_size;

    ACE_UINT64 total_usecs = 0;
    if (amr_write_time > 0)
    {
        total_usecs = 1000000*sum_amr_time_write.sec() + sum_amr_time_write.usec();
        avg_amr_time_write = static_cast<ACE_UINT32>(total_usecs/amr_write_time);
        //std::cout<<"total_usecs = "<<total_usecs<<" ("<<sum_amr_time_write.sec()<<","<<sum_amr_time_write.usec()<<") "<<" amr_frame_num = "<<amr_frame_num<<" avg_amr_time_write ="<<avg_amr_time_write<<std::endl;
    }
    
    if (h264_c_frame_num > 0)
    {
        total_usecs = 1000000*sum_h264_c_time_write.sec() + sum_h264_c_time_write.usec();
        avg_c_h264_time_write = static_cast<ACE_UINT32>(total_usecs / h264_c_frame_num);

        avg_c_h264_block_size = sum_c_h264_block_size / h264_c_frame_num;
    }

    if (h264_i_frame_num > 0)
    {
        total_usecs =  1000000*sum_h264_i_time_write.sec() + sum_h264_i_time_write.usec();
        avg_i_h264_time_write = static_cast<ACE_UINT32>(((double)total_usecs/ h264_i_frame_num));
        avg_i_h264_block_size = sum_i_h264_block_size / h264_i_frame_num;
    }

    //计算丢包率
    ACE_UINT32 amr_rtp_num = amr_rtp_lose_num_ + amr_recv_rtp_num_;
    if (amr_rtp_num > 0)
    {
        amr_rtp_lose_rate_ = (double)amr_rtp_lose_num_/(double)(amr_rtp_num);
    }

    ACE_UINT32 h264_rtp_num = h264_rtp_lose_num_ + h264_recv_rtp_num_;
    if (h264_rtp_num > 0)
    {
        h264_rtp_lose_rate_ = (double)h264_rtp_lose_num_/(double)(h264_rtp_num);
    }

    ACE_UINT32 rtp_num = h264_rtp_num + amr_rtp_num;
    if (rtp_num > 0)
    {
        rtp_lose_rate_ = (double)(h264_rtp_lose_num_+amr_rtp_lose_num_)/(double)(rtp_num);
    }
}

void SessionResult::UpdateWriteTime( ACE_Time_Value time_value,bool is_h264 /*= true*/ ,bool is_iframe )
{
    if (!is_h264)
    {
        if (time_value > max_amr_time_write)
        {
            max_amr_time_write = time_value;
        }
        if (time_value < min_amr_time_write)
        {
            min_amr_time_write = time_value;
        }
        sum_amr_time_write = sum_amr_time_write + time_value;
        ++amr_write_time;
	return;
    }

    if (!is_iframe)
    {
        if (time_value > max_c_h264_time_write)
        {
            max_c_h264_time_write = time_value;
        }
        if (time_value < min_c_h264_time_write)
        {
            min_c_h264_time_write = time_value;
        }
        sum_h264_c_time_write = sum_h264_c_time_write + time_value;
    }
    else
    {
        if (time_value > max_i_h264_time_write)
        {
            max_i_h264_time_write = time_value;
        }
        if (time_value < min_i_h264_time_write)
        {
            min_i_h264_time_write = time_value;
        }
        sum_h264_i_time_write = sum_h264_i_time_write + time_value;
    }
}

void SessionResult::UpdateDelayTime( ACE_Time_Value time1_value,ACE_Time_Value time2_value )
{
    span_sum_time_delay_s_w += time1_value;
    sum_time_delay_s_w += time1_value;
    ++span_frame_num;
    if (time1_value > span_max_time_delay_s_w)
    {
        span_max_time_delay_s_w = time1_value;
    }
    if (time1_value > max_time_delay_s_w)
    {
        max_time_delay_s_w = time1_value;
    }

    span_sum_time_delay_s_d += time2_value;
    sum_time_delay_s_d += time2_value;
    if (time2_value > span_max_time_delay_s_d)
    {
        span_max_time_delay_s_d = time2_value;
    }
    if (time2_value > max_time_delay_s_d)
    {
        max_time_delay_s_d = time2_value;
    }
}

std::string SessionResult::AmrResToString()
{
	std::string amr_result = (boost::format("%20d %20d %20s %20d %20s")
		%amr_block_size 
		%amr_frame_num
		%GetTimeStr(max_amr_time_write).c_str()
		%avg_amr_time_write
		%GetTimeStr(min_amr_time_write).c_str()).str();

	return amr_result;
}

std::string SessionResult::H264ResToString()
{
	
	std::string h264_c_result = (boost::format("%20d %20d %20s %20d %20s %15d")
		%max_c_h264_block_size
		%avg_c_h264_block_size
		%GetTimeStr(max_c_h264_time_write).c_str()	
		%avg_c_h264_time_write
		%GetTimeStr(min_c_h264_time_write).c_str()	
		%h264_c_frame_num
		).str();


	std::string h264_i_result = (boost::format("%20d %20d %20s %20d %20s %15d")
		%max_i_h264_block_size
		%avg_i_h264_block_size
		%GetTimeStr(max_i_h264_time_write).c_str()	
		%avg_i_h264_time_write
		%GetTimeStr(min_i_h264_time_write).c_str()	
		%h264_i_frame_num
		).str();

	return (h264_c_result + " " + h264_i_result);
}

std::string SessionResult::GenResToString()
{
	ACE_Time_Value e_time = end_time;
	if (end_time.sec() == 0)
	{
		e_time = ACE_OS::gettimeofday();
	}

	std::string gen_result = (boost::format("%38s %15d %15d %20s %20s")
		%session_id.c_str()
		%total_size 
		%GetTotalSec(e_time - begin_time)
		%TimeUtil::ParseTimeToStr(begin_time).c_str()
		%TimeUtil::ParseTimeToStr(e_time).c_str()
		).str();

	return gen_result;
}

std::string SessionResult::ResHeader()
{
	std::string gen_result_header = (boost::format("%38s %15s %15s %20s %20s")
		%"session_id"
		%"total_size" 
		%"total_time"
		%"begin_time"
		%"end_time"
		).str();

	std::string h264_c_header = (boost::format("%20s %20s %20s %20s %20s %15s")
		%"max_naulc_size"
		%"avg_naulc_size"
		%"Tw_c_max"
		%"Tw_c_avg"
		%"Tw_c_min"
		%"naul_c_num"
		).str();

	std::string h264_i_header = (boost::format("%20s %20s %20s %20s %20s %15s")
		%"max_nauli_size"
		%"avg_nauli_size"
		%"Tw_i_max"
		%"Tw_i_avg"
		%"Tw_i_min"
		%"naul_i_num"
		).str();

	std::string amr_result_header = (boost::format("%20s %20s %20s %20s %20s")
		%"amr_block_size" 
		%"amr_frame_num"
		%"Tw_a_max"
		%"Tw_a_avg"
		%"Tw_a_min").str();

    std::string rtp_header = (boost::format("%15s %15s %15s %15s %15s %15s %15s")
        %"a_rtp_lose_num"
        %"a_rtp_recv_num"
        %"a_rtp_lose_rate"
        %"h_rtp_lose_num"
        %"h_rtp_recv_num"
        %"h_rtp_lose_rate"
        %"rtp_lose_rate"
        ).str();

	return gen_result_header + " " + h264_c_header + " " + h264_i_header + " " + amr_result_header + " " + rtp_header;
}

std::string SessionResult::RtpResToString()
{
    std::string rtp_info = (boost::format("%15d %15d %15f %15d %15d %15f %15f")
        %amr_rtp_lose_num_
        %amr_recv_rtp_num_
        %amr_rtp_lose_rate_
        %h264_rtp_lose_num_
        %h264_recv_rtp_num_
        %h264_rtp_lose_rate_
        %rtp_lose_rate_
        ).str();

    return rtp_info;
}

std::string SessionResult::ResString()
{
	std::string res(GenResToString());
	res = res + " " + H264ResToString() + " " + AmrResToString() + " " + RtpResToString();
	return res;
}


void SessionResult::UpdateRtpNum( int recv_num,int lose_num /*= 0*/,bool is_h264 /*= false*/ )
{
    if (is_h264)
    {
        h264_recv_rtp_num_ += recv_num;
        h264_rtp_lose_num_ += lose_num;
    }
    else
    {
        amr_recv_rtp_num_ += recv_num;
        amr_rtp_lose_num_ += lose_num;
    }
}


ThreadMsgQuereStat::ThreadMsgQuereStat( ACE_UINT32 msg_que_len,ACE_Time_Value time )
    :msg_que_len(msg_que_len),time(time)
{
}

std::string ThreadMsgQuereStat::ToString()
{
    return (boost::format("%s\t%d") %TimeUtil::ParseTimeToStr(time).c_str() %msg_que_len).str();
}

ThreadMsgQuereStat::~ThreadMsgQuereStat()
{
}

ThreadContext::ThreadContext( ACE_UINT32 worker_id )
    :worker_id(worker_id)
{
#ifdef WIN32
	const std::string result_dir("d:/result");
#else
	const std::string result_dir("/home/wwx21870/result");
#endif

	ACE_Time_Value now = ACE_OS::gettimeofday();
	base_dir = (boost::format("%s/result_%d_%d") %result_dir.c_str() %worker_id %now.sec()).str();
	boost::filesystem::path work_path(base_dir.c_str());
	boost::filesystem::create_directories(work_path);

    //base_time_ = ACE_OS::gettimeofday();
    base_time_ =ubp::bdc::framework::TimeUtil::GetCurRelativeTime();  //by zwx435552, for relative timer of base_time_  in test_context
		
    last_check_time_ = base_time_;
}

std::string ThreadContext::ToString()
{
    std::string result = (boost::format("%10d \n") %worker_id).str();

    BOOST_FOREACH(P_ThreadMsgQuereStat_T& stat,stats_vec)
    {
        result = result + stat->ToString() + '\n';
    }

    stats_vec.clear();

    return result;
}

void ThreadContext::Dump(bool is_over)
{
    if(session_results.empty())
    {
       	stats_vec.clear();
        return;
	}
	   
	DumpThreadStat();
	DumpSessionStat();

    SessionResultMap::iterator iter = session_results.begin();
	while(iter != session_results.end())
	{
		P_SessionResult_T result = iter->second;
		if(result->is_over)
	    {
			session_results.erase(iter++);
		}
		else
		{
			++iter;
		}
	}

}

void ThreadContext::AddSessionResult( P_SessionResult_T session_result )
{
    session_results[session_result->session_id] = session_result;
}

P_SessionResult_T ThreadContext::GetSessionResult( std::string session_id )
{
    P_SessionResult_T temp;
    SessionResultMap::iterator iter = session_results.find(session_id);
    if (iter == session_results.end())
    {
        return temp;
    }

    return iter->second;
}

void ThreadContext::DumpThreadStat()
{
	std::string	stat_filename = (boost::format("%s/trheadstat_%d.txt") %base_dir.c_str() %worker_id).str();
	
	ACE_Time_Value now = ACE_OS::gettimeofday();
	std::ofstream outfile (stat_filename.c_str(),ofstream::app);
	outfile.write("\n\n\n\n\n",5);
	std::string time_str(TimeUtil::ParseTimeToStr(now));
	outfile.write(time_str.c_str(),time_str.length());

	std::string header("===============================================info_start===============================\n");
	outfile.write(header.c_str(),header.length());
	std::string str(ToString());
	outfile.write(str.c_str(),str.length());

	outfile.close();
}

void ThreadContext::DumpSessionStat()
{
	std::string	stat_filename = (boost::format("%s/session_stat_list.txt") %base_dir.c_str()).str();
	std::ofstream outfile (stat_filename.c_str(),ofstream::app);
	ACE_Time_Value now = ACE_OS::gettimeofday();

	std::string time_str(TimeUtil::ParseTimeToStr(now));
    outfile.write("\n",1);
	outfile.write(time_str.c_str(),time_str.length());
	outfile.write("\n",1);

	std::string header(SessionResult::ResHeader());
	outfile.write(header.c_str(),header.length());

	SessionResultMap::iterator iter = session_results.begin();
	while(iter != session_results.end())
	{
		outfile.write("\n",1);
		P_SessionResult_T result = iter->second;
		std::string str(result->ToString());
		outfile.write(str.c_str(),str.length());
		++iter;
	}

	outfile.close();
}

void ThreadContext::DumpSessionResult()
{

}

#endif