#ifndef MSP_LOG_SRV_H
#define MSP_LOG_SRV_H

/*location*/
#define FILENAME strrchr(__FILE__,'\\')?strrchr(__FILE__,'\\')+1:__FILE__
#define LOCATION FILENAME,__LINE__,__FUNCTION__

#pragma once

#include <iostream>
#include <string>
#include <boost/filesystem.hpp>
#include <boost/smart_ptr/shared_ptr.hpp>
#include <boost/log/expressions.hpp>
#include <boost/log/attributes/constant.hpp>
#include <boost/log/attributes/timer.hpp>
#include <boost/log/attributes/scoped_attribute.hpp>
#include <boost/log/sources/channel_logger.hpp>
#include <boost/log/sources/record_ostream.hpp>
#include <boost/log/sources/severity_channel_logger.hpp>
#include <boost/log/sources/global_logger_storage.hpp>
#include <boost/log/sources/record_ostream.hpp>
#include <boost/log/sinks.hpp>
#include <boost/log/sinks/sync_frontend.hpp>
#include <boost/log/sinks/text_ostream_backend.hpp>
#include <boost/log/utility/setup/file.hpp>
#include <boost/log/utility/setup/common_attributes.hpp>
#include <boost/log/utility/manipulators/add_value.hpp>
#include <boost/log/support/date_time.hpp>
#include <boost/log/detail/format.hpp>
#include <boost/log/detail/thread_id.hpp>
#include <boost/log/trivial.hpp>
#include <boost/phoenix/phoenix.hpp>

namespace logging = boost::log;
namespace src = boost::log::sources;
namespace expr = boost::log::expressions;
namespace keywords = boost::log::keywords;
namespace sinks = boost::log::sinks;

using boost::shared_ptr;

enum severity_level {
    debug = 0,
    info = 1,
    warning = 2,
    error = 3,
    critical = 4
};

typedef src::severity_channel_logger<severity_level, std::string> LogType;

void LogInit();

void ClientLogOut(int level, std::string msg);

void AddLogModule(const std::string moduleName, const std::string dir);

BOOST_LOG_INLINE_GLOBAL_LOGGER_INIT(__native_log__, LogType) {
    // Specify the channel name on construction, similarly as with the channel_logger
    return LogType(keywords::channel = "native");
}


#define MSP_LOG_CH_SEC(_lg_, _level_) BOOST_LOG_SEV(_lg_, _level_)  <<"[" << #_level_ << "]:["  << std::string(FILENAME)+ ":" + std::to_string(__LINE__) +"] "

#define MSP_LOG_DEBUG        MSP_LOG_CH_SEC(__native_log__::get(), debug)
#define MSP_LOG_INFO        MSP_LOG_CH_SEC(__native_log__::get(), info)
#define MSP_LOG_WARNING        MSP_LOG_CH_SEC(__native_log__::get(), warning)
#define MSP_LOG_ERROR        MSP_LOG_CH_SEC(__native_log__::get(), error)
#define MSP_LOG_CRITICAL    MSP_LOG_CH_SEC(__native_log__::get(), critical)
#define MSP_LOG_ENTER        MSP_LOG_CH_SEC(__native_log__::get(), info) << std::string(__FUNCTION__) + " enter!"
#define MSP_LOG_EXIT        MSP_LOG_CH_SEC(__native_log__::get(), info) << std::string(__FUNCTION__) + " exit!"

#endif //MSP_LOG_SRV_H

