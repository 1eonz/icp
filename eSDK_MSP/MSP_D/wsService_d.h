//
// Created by p00451414 on 2019/5/24.
//

#ifndef ESDK_MSP_WSSERVICE_D_H
#define ESDK_MSP_WSSERVICE_D_H
#pragma once

#define WIN32_LEAN_AND_MEAN
#include "msp_common_def.h"
#include <boost/system/error_code.hpp>
#include <boost/asio/ssl/context.hpp>
#include "log/logsrv.h"
#include "json.h"
#include <boost\thread\thread.hpp>
#include "../msp_service_s.h"


typedef boost::shared_mutex Mutex;
typedef boost::shared_lock<Mutex> ReadLock;
typedef boost::upgrade_lock<Mutex> UpgradeLock;
typedef boost::upgrade_to_unique_lock<Mutex> UpgradedLock;
typedef boost::unique_lock<Mutex> WriteLock;

BOOST_LOG_INLINE_GLOBAL_LOGGER_INIT(__daemon_log__, LogType)
{
    // Specify the channel name on construction, similarly as with the channel_logger
    return LogType(keywords::channel = "daemon");
}

#define LOG_DBG			MSP_LOG_CH_SEC(__daemon_log__::get(), debug)
#define LOG_INF			MSP_LOG_CH_SEC(__daemon_log__::get(), info)
#define LOG_WRN			MSP_LOG_CH_SEC(__daemon_log__::get(), warning)
#define LOG_ERR			MSP_LOG_CH_SEC(__daemon_log__::get(), error)
#define LOG_CRT			MSP_LOG_CH_SEC(__daemon_log__::get(), critical)
#define LOG_ENTER		MSP_LOG_CH_SEC(__daemon_log__::get(), info) << std::string(__FUNCTION__) + " enter!"
#define LOG_EXIT		MSP_LOG_CH_SEC(__daemon_log__::get(), info) << std::string(__FUNCTION__) + " exit!"

extern int g_service_status;


void add_certificate_authority(boost::asio::ssl::context& ctx,const char *certFile);



int installCert();
int verifyCert();
int monitorServiceStatus();

#endif //ESDK_MSP_WSSERVICE_D_H
