/********************************************************************
Copyright 2012,TD-Tech. Co., Ltd.
Filename:      bdc_trace.hpp
Author:      Wu Gang
Created:       2012/08/21 9:02
Description:
*********************************************************************/
#ifndef UBP_BDC_TRACE_DEF_HPP_
#define UBP_BDC_TRACE_DEF_HPP_

#include "ubp_trace.hpp"

#define UBP_FRAMEWORK_DEBUG(A) //LOG4CXX_DEBUG(log4cxx::Logger::getLogger("BDC.FRAMEWORK"), A)
#define UBP_FRAMEWORK_INFO(A) // LOG4CXX_INFO(log4cxx::Logger::getLogger("BDC.FRAMEWORK"), A)
#define UBP_FRAMEWORK_WARN(A) // LOG4CXX_WARN(log4cxx::Logger::getLogger("BDC.FRAMEWORK"), A)
#define UBP_FRAMEWORK_ERROR(A) // LOG4CXX_ERROR(log4cxx::Logger::getLogger("BDC.FRAMEWORK"), A)
#define UBP_FRAMEWORK_FATAL(A) // LOG4CXX_FATAL(log4cxx::Logger::getLogger("BDC.FRAMEWORK"), A)

#endif //UBP_BDC_TRACE_HPP_

