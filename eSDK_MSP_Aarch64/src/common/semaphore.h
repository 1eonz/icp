/*Copyright 2015 Huawei Technologies Co., Ltd. All rights reserved.
eSDK is licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at
		http://www.apache.org/licenses/LICENSE-2.0
Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.*/

/********************************************************************
filename		: 	semaphore.h
author			:	cwx1035118
created		    :	2015/1/8
description		:	信号量类定义  跨平台使用
copyright		:	Copyright (C) 2015-2017
history			:	2003/4/20 初始版本
*********************************************************************/

#ifndef _SEMAPHORE_H_INCLUDED_
#define _SEMAPHORE_H_INCLUDED_

#include <boost/thread/condition_variable.hpp>
#include <boost/thread/mutex.hpp>    
#include <boost/thread/lock_types.hpp>
#include "boost/thread.hpp"
#include "boost/date_time/posix_time/posix_time.hpp"


class BoostSemaphore
{
	//The current semaphore count.
	unsigned int count_;

	//mutex_ protects count_.
	//Any code that reads or writes the count_ data must hold a lock on
	boost::mutex mutex_;

	////Code that increments count_ must notify the condition variable.
	//boost::condition_variable condition_;

	//m_timeout release semaphore
	unsigned long m_timeout;

public:
	explicit BoostSemaphore()
		:count_(0)
	{
	}

	unsigned int get_count() //for debugging/testing only
	{
		return count_;
	}

	void signal() //called"release" 
	{
		mutex_.lock();
		count_ = 0;
		mutex_.unlock();
		//condition_.notify_one();
	}

	bool waitMS(unsigned int timeoutMS) //called"acquire" in Java
	{
		mutex_.lock();
		count_ = 1;
		mutex_.unlock();
		m_timeout = GetCurrentStamp64() + timeoutMS; 
		while (count_ > 0)
		{
			boost::this_thread::sleep(boost::posix_time::milliseconds(10));
			if (GetCurrentStamp64() >= m_timeout) { 
				break; 
			}
			//condition_.wait(lock);
		}
		return count_ == 0;
	}

	int64_t GetCurrentStamp64()
	{
		boost::posix_time::ptime epoch(boost::gregorian::date(1970, boost::gregorian::Jan, 1));
		boost::posix_time::time_duration time_from_epoch =
			boost::posix_time::second_clock::universal_time() - epoch;
		return time_from_epoch.total_microseconds();
	}

};


class BoostMutex
{
public:
	BoostMutex(boost::mutex *mutex)
	{
		m_boostMutex_ = mutex;
		m_boostMutex_->lock();
	}
	~BoostMutex()
	{
		m_boostMutex_->unlock();
	}
	//mutex_ protects count_.
	//Any code that reads or writes the count_ data must hold a lock on
	boost::mutex *m_boostMutex_;
};

#ifndef _WIN32
#define Sleep(ms)  	\
{					\
	boost::this_thread::sleep(boost::posix_time::milliseconds(ms));	\
}


class SnapShotSemaphora {

public:
    //The current semaphore count.
    unsigned int count_;
	
    //mutex_ protects count_.
    //Any code that reads or writes the count_ data must hold a lock on
    //the mutex.
    boost::mutex mutex_;

	//Code that increments count_ must notify the condition variable.
	boost::condition_variable condition_;
public:
	SnapShotSemaphora() 
	:count_(0){

	}

	void post() {
        boost::unique_lock<boost::mutex> lock(mutex_);
        ++count_;
        //Wake up any waiting threads.
        //Always do this, even if count_ wasn't 0 on entry.
        //Otherwise, we might not wake up enough waiting threads if we
        //get a number of signal() calls in a row.
        condition_.notify_one();
	}

	void wait() {
        boost::unique_lock<boost::mutex> lock(mutex_);
        while (count_ == 0)
        {
             condition_.wait(lock);
        }
        --count_;
	}
};
#endif

#endif
