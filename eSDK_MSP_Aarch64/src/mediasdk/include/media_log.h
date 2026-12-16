#ifndef MEDIA_LOG_H
#define MEDIA_LOG_H

#include <strstream>  
#include <ostream>  
#include <iostream>  
#include <stdio.h>
#include "media_util.h"
using namespace std;  


#ifndef WIN32
#include "securec.h"
#include <string.h>
#include <memory.h>
#endif
#define MAX_TRACE_LINE_LEN 1024

extern MediaSDKLogOut *media_sdk_logger;
 
/*****   DC.SDK  begin  ******/
// static log4cxx::LoggerPtr media_sdk_logger(log4cxx::Logger::getLogger("MEDIA_SDK"));
// #define UBP_MEDIA_SDK_DEBUG(A) LOG4CXX_DEBUG(media_sdk_logger, A)
// #define UBP_MEDIA_SDK_INFO(A) LOG4CXX_INFO(media_sdk_logger, A)
// #define UBP_MEDIA_SDK_WARN(A) LOG4CXX_WARN(media_sdk_logger, A)
// #define UBP_MEDIA_SDK_ERROR(A) LOG4CXX_ERROR(media_sdk_logger, A)
// #define UBP_MEDIA_SDK_FATAL(A) LOG4CXX_FATAL(media_sdk_logger, A)
//#define UBP_MEDIA_SDK_INFO3(RES,OP,MSG) LOG4CXX_DEBUG(media_sdk_logger, "<" << RES << "," <<OP<<">" <<MSG)

#define UBP_MEDIA_SDK_LOG(LV,A) if (media_sdk_logger != NULL) { \
	char _buffer_[MAX_TRACE_LINE_LEN] = {0};\
	ostrstream __out_(_buffer_, MAX_TRACE_LINE_LEN);\
	__out_ <<"[MEDIA_SDK]"<< A;\
	media_sdk_logger(LV, __out_.str());\
}

#define UBP_MEDIA_SDK_DEBUG(A) UBP_MEDIA_SDK_LOG(MEDIA_SDK_DEBUG, "[Debug]" << A)
#define UBP_MEDIA_SDK_INFO(A)  UBP_MEDIA_SDK_LOG(MEDIA_SDK_INFO, "[Info]" <<A)
#define UBP_MEDIA_SDK_WARN(A)  UBP_MEDIA_SDK_LOG(MEDIA_SDK_WARN, "[Warn]" <<A)
#define UBP_MEDIA_SDK_ERROR(A) UBP_MEDIA_SDK_LOG(MEDIA_SDK_ERROR, "[Error]" <<A)
#define UBP_MEDIA_SDK_FATAL(A) UBP_MEDIA_SDK_LOG(MEDIA_SDK_FATAL, "[Fatal]" <<A)
#define UBP_MEDIA_SDK_INFO3(RES,OP,MSG) UBP_MEDIA_SDK_LOG(MEDIA_SDK_DEBUG, "[Info]<" << RES << "," <<OP<<">" <<MSG)

#ifdef WIN32
    #define UBP_SAFE_VSNPRINTF_S(BUFFER,SIZE,FORMAT,VA_LIST)\
    _vsnprintf_s(BUFFER,SIZE,FORMAT,VA_LIST);
#else
    #define UBP_SAFE_VSNPRINTF_S(BUFFER,SIZE,FORMAT,VA_LIST)\
    vsnprintf(BUFFER,SIZE,FORMAT,VA_LIST);
#endif

#ifdef WIN32
    #define UBP_SAFE_SNPRINTF_S(BUFFER,SIZE,FORMAT,...)\
    _snprintf_s(BUFFER,SIZE,_TRUNCATE,FORMAT,##__VA_ARGS__);
#else
    #define UBP_SAFE_SNPRINTF_S(BUFFER,SIZE,FORMAT,...)\
    snprintf(BUFFER,SIZE,FORMAT,##__VA_ARGS__);
#endif

#ifdef WIN32
    #define UBP_SAFE_MEMSET_S(BUFFER,CHAR,SIZE)\
    SecureZeroMemory(BUFFER,SIZE);
#else
    #define UBP_SAFE_MEMSET_S(BUFFER,CHAR,SIZE)\
    memset_s(BUFFER,SIZE,CHAR,SIZE);
#endif
#ifdef WIN32
    #define UBP_SAFE_MEMCPY_S(BUFFER,SRC,SIZE)\
    memcpy_s(BUFFER,SIZE,SRC,SIZE);
#else
    #define UBP_SAFE_MEMCPY_S(BUFFER,SRC,SIZE)\
    memcpy_s(BUFFER,SIZE,SRC,SIZE);
#endif

#ifdef WIN32
    #define UBP_SAFE_STRNCPY_S(BUFFER,SRC,SIZE)\
    strncpy_s(BUFFER,SIZE,SRC,SIZE);
#else
    #define UBP_SAFE_STRNCPY_S(BUFFER,SRC,SIZE)\
    strncpy_s(BUFFER,SIZE,SRC,SIZE);
#endif

#endif