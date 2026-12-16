#include "bdc_time_util.hpp"

#include "boost/date_time/gregorian/gregorian.hpp"
#include "boost/date_time/posix_time/posix_time_io.hpp"
#include "boost/date_time/posix_time/time_parsers.hpp"
#include "boost/date_time/local_time_adjustor.hpp"
#include "boost/date_time/c_local_time_adjustor.hpp"
#include "boost/format.hpp"
#include "ace/Date_Time.h"
#include "ace/OS.h"
#include "ace/Date_Time.h"
#include "ace/Time_Value.h"

#include "trace_def.hpp"

using namespace ubp::bdc::framework;

typedef boost::date_time::c_local_adjustor<boost::posix_time::ptime> local_adj;

const boost::gregorian::date d(1970,1,1);
const boost::posix_time::ptime base_time(d);
const boost::posix_time::ptime local_base_time = local_adj::utc_to_local(base_time);

bool ubp::bdc::framework::TimeUtil::ParseTimeFromStr(std::string time_str, ACE_Time_Value& time_value )
{
    boost::posix_time::ptime tmp_time;
    try
    {
        tmp_time = boost::posix_time::time_from_string(time_str.c_str());
    }
    catch (...)
    {
        UBP_FRAMEWORK_ERROR("TimeUtil::ParseTimeFromStr:invalid time format.time = "<<time_str.c_str()<<".");
        return false;
    }

    if (tmp_time.is_not_a_date_time())
    {
        UBP_FRAMEWORK_ERROR("TimeUtil::ParseTimeFromStr:invalid time format.time = "<<time_str.c_str()<<".");
        return false;
    }

    boost::posix_time::time_duration duation = tmp_time - local_base_time;
    ACE_Time_Value ace_time(duation.total_seconds(),0);
    time_value = ace_time;

    return true;
}

bool ubp::bdc::framework::TimeUtil::ParseTimeFromStr(std::string time_str, time_t& time )
{
    boost::posix_time::ptime tmp_time;
    try
    {
        tmp_time = boost::posix_time::time_from_string(time_str.c_str());
    }
    catch (...)
    {
        UBP_FRAMEWORK_ERROR("TimeUtil::ParseTimeFromStr:invalid time format.time = "<<time_str.c_str()<<".");
        return false;
    }

    if (tmp_time.is_not_a_date_time())
    {
        UBP_FRAMEWORK_ERROR("TimeUtil::ParseTimeFromStr:invalid time format.time = "<<time_str.c_str()<<".");
        return false;
    }

    boost::posix_time::time_duration duation = tmp_time - local_base_time;
    time = duation.total_seconds();

    return true;
}


std::string ubp::bdc::framework::TimeUtil::ParseTimeToStr( time_t time )
{
    ACE_Time_Value ace_time(time,0);
    return ParseTimeToStr(ace_time);
}

std::string ubp::bdc::framework::TimeUtil::ParseTimeToStr( const ACE_Time_Value& time_value )
{
    ACE_Date_Time date(time_value);

    return (boost::format("%4d-%02d-%02d %02d:%02d:%02d")
        %date.year()
        %date.month()
        %date.day()
        %date.hour()
        %date.minute()
        %date.second()).str();
}

std::string ubp::bdc::framework::TimeUtil::ParseNowTimeToStr()
{
    ACE_Time_Value time = ACE_OS::gettimeofday();
    return ParseTimeToStr(time);
}

/*Here we provide relative time from starting of system, then transfer it to ACE_Time_Value or write it to string in x86_64.
   For DC in windows we still provide abs time. Modified by zwx435552*/
ACE_Time_Value ubp::bdc::framework::TimeUtil::GetCurRelativeTime()
{
#ifdef WIN32
	ACE_Time_Value time(ACE_OS::gettimeofday());
#else		
        timespec curr_ts;
        clock_gettime(4, &curr_ts);
        ACE_Time_Value time(curr_ts.tv_sec, curr_ts.tv_nsec/1000); 
#endif
        return time;
}

std::string ubp::bdc::framework::TimeUtil::ParseRelativeTimeToStr()
{
#ifdef WIN32
         ACE_Time_Value time(ACE_OS::gettimeofday());
#else		
        timespec curr_ts;
        clock_gettime(4, &curr_ts);
        ACE_Time_Value time(curr_ts.tv_sec, curr_ts.tv_nsec/1000); 
#endif       
        return ParseTimeToStr(time);
}


