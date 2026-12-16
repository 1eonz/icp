#ifndef BDC_FRAMEWORK_BDC_TIME_UTIL_HPP_
#define BDC_FRAMEWORK_BDC_TIME_UTIL_HPP_

#include <string>
#include "ace/Time_Value.h"
#include "bdc_framework_def.hpp"

namespace ubp
{
namespace bdc
{
namespace framework
{

class BDC_FRAMEWORK_IMPORT_EXPORT TimeUtil
{
public:
//从形如2013-03-20 11-12-13
static bool ParseTimeFromStr(std::string time_str, ACE_Time_Value& time_value);
static bool ParseTimeFromStr(std::string time_str, time_t& time);
static std::string ParseTimeToStr(const ACE_Time_Value& time_value);
static std::string ParseTimeToStr(time_t time);
static std::string ParseNowTimeToStr();

/*Modified by zwx435552.2017-04-14.*/
static ACE_Time_Value  GetCurRelativeTime(); 
static std::string ParseRelativeTimeToStr(); 
};
}
}
}

#endif
