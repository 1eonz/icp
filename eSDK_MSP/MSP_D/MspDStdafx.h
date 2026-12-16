//
// Created by p00451414 on 2019/7/11.
//

#ifndef ESDK_MSP_MSPDSTDAFX_H
#define ESDK_MSP_MSPDSTDAFX_H
#pragma once
#define WIN32_LEAN_AND_MEAN
#define IDR_PAUSE 12
#define IDR_START 13
#define IDR_CLOSE 14

#define UM_CHECK_CONNECTION WM_APP+1024

#include <boost\thread\thread.hpp>

#ifndef ESDK_MSP_MUTEX
#define ESDK_MSP_MUTEX
typedef boost::shared_mutex Mutex;
typedef boost::shared_lock<Mutex> ReadLock;
typedef boost::upgrade_lock<Mutex> UpgradeLock;
typedef boost::upgrade_to_unique_lock<Mutex> UpgradedLock;
typedef boost::unique_lock<Mutex> WriteLock;
#endif //ESDK_MSP_MUTEX
#endif //ESDK_MSP_MSPDSTDAFX_H
