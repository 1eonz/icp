//
// Created by p00451414 on 2019/7/10.
//

#ifndef ESDK_MSP_MSPSSTDAFX_H
#define ESDK_MSP_MSPSSTDAFX_H

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#endif

#pragma once

#include <boost/thread/thread.hpp>

#ifndef ESDK_MSP_MUTEX
#define ESDK_MSP_MUTEX
typedef boost::shared_mutex Mutex;
typedef boost::shared_lock<Mutex> ReadLock;
typedef boost::upgrade_lock<Mutex> UpgradeLock;
typedef boost::upgrade_to_unique_lock<Mutex> UpgradedLock;
typedef boost::unique_lock<Mutex> WriteLock;
#endif //ESDK_MSP_MUTEX
#endif //ESDK_MSP_MSPSSTDAFX_H
