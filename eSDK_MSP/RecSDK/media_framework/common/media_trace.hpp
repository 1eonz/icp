#ifndef MRS_REC_MEDIA_TRACE_HPP_
#define MRS_REC_MEDIA_TRACE_HPP_

#include "ubp_trace.hpp"
#include "media_log.h"

//#define MRS_LOG_DEBUG(A) LOG4CXX_DEBUG(log4cxx::Logger::getLogger("MRS.COMMON"), A)
//#define MRS_LOG_INFO(A) LOG4CXX_INFO(log4cxx::Logger::getLogger("MRS.COMMON"), A)
//#define MRS_LOG_WARN(A) LOG4CXX_WARN(log4cxx::Logger::getLogger("MRS.COMMON"), A)
//#define MRS_LOG_ERROR(A) LOG4CXX_ERROR(log4cxx::Logger::getLogger("MRS.COMMON"), A)
//#define MRS_LOG_FATAL(A) LOG4CXX_FATAL(log4cxx::Logger::getLogger("MRS.COMMON"), A)

//#define MEDIA_LOG_DEBUG(A) //LOG4CXX_DEBUG(log4cxx::Logger::getLogger("MEDIA"), A)
//#define MEDIA_LOG_INFO(A) //LOG4CXX_INFO(log4cxx::Logger::getLogger("MEDIA"), A)
//#define MEDIA_LOG_WARN(A) //LOG4CXX_WARN(log4cxx::Logger::getLogger("MEDIA"), A)
//#define MEDIA_LOG_ERROR(A)// LOG4CXX_ERROR(log4cxx::Logger::getLogger("MEDIA"), A)
//#define MEDIA_LOG_FATAL(A) //LOG4CXX_FATAL(log4cxx::Logger::getLogger("MEDIA"), A)

//#define MEDIA_LOG_DEBUG(A) UBP_MEDIA_SDK_LOG(MEDIA_SDK_DEBUG, "[Debug]" << A)
//#define MEDIA_LOG_INFO(A)  UBP_MEDIA_SDK_LOG(MEDIA_SDK_INFO, "[Info]" <<A)
//#define MEDIA_LOG_WARN(A)  UBP_MEDIA_SDK_LOG(MEDIA_SDK_WARN, "[Warn]" <<A)
//#define MEDIA_LOG_ERROR(A) UBP_MEDIA_SDK_LOG(MEDIA_SDK_ERROR, "[Error]" <<A)
//#define MEDIA_LOG_FATAL(A) UBP_MEDIA_SDK_LOG(MEDIA_SDK_FATAL, "[Fatal]" <<A)

#define MEDIA_LOG_DEBUG(A) UBP_MEDIA_SDK_LOG(MEDIA_SDK_INFO, "[Info]" <<A)
#define MEDIA_LOG_INFO(A)  UBP_MEDIA_SDK_LOG(MEDIA_SDK_INFO, "[Info]" <<A)
#define MEDIA_LOG_WARN(A) UBP_MEDIA_SDK_LOG(MEDIA_SDK_INFO, "[Info]" <<A)
#define MEDIA_LOG_ERROR(A) UBP_MEDIA_SDK_LOG(MEDIA_SDK_INFO, "[Info]" <<A)
#define MEDIA_LOG_FATAL(A) UBP_MEDIA_SDK_LOG(MEDIA_SDK_INFO, "[Info]" <<A)

#endif