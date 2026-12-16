/********************************************************************
Copyright 2012,TD-Tech. Co., Ltd.
Filename:    threadpool_impl.hpp
Author:      XiaoLongguang
Created:     2012/07/23 11:15
Description:
*********************************************************************/

#ifndef  PLATFORM_MODULES_THREAD_THREADPOOL_IMPL_HPP_
#define  PLATFORM_MODULES_THREAD_THREADPOOL_IMPL_HPP_

#include <map>
#include <iostream>

#include <ace/Activation_Queue.h>
#include "ace/Null_Mutex.h"
#include "ace/Singleton.h"

#include "ubp_trace.hpp"
#include "thread_def.hpp"
#include "ubp_threadpool.hpp"
#include "leader_follower.hpp"
#include "module_base.hpp"

namespace ubp
{
namespace platform
{
namespace thread
{

#define UBP_THREAD_DEBUG(LOG) //UBP_LOGGER_DEBUG("PLATFORM.THREAD", LOG)
#define UBP_THREAD_INFO(LOG) //UBP_LOGGER_INFO("PLATFORM.THREAD", LOG)
#define UBP_THREAD_WARN(LOG)  //UBP_LOGGER_WARN("PLATFORM.THREAD", LOG)
#define UBP_THREAD_ERROR(LOG) // UBP_LOGGER_ERROR("PLATFORM.THREAD", LOG)
#define UBP_THREAD_FATAL(LOG) // UBP_LOGGER_FATAL("PLATFORM.THREAD", LOG)

typedef std::map<ACE_UINT64, ACE_thread_t>  MapTask;
typedef std::map<ACE_UINT64, ACE_thread_t>::iterator TaskIter;

class ThreadPoolImpl :
  public ubp::platform::frame::ModuleBase<ThreadPool>,
  public ACE_Task_Base
{
    friend class ACE_Singleton<ThreadPoolImpl, ACE_Recursive_Thread_Mutex>;

    static const ACE_UINT32 DEFAULT_SCHEDULE_TIME = 1;
    static const ACE_UINT32 DEFAULT_MIN_THREAD_NUMBER = 10;
    static const ACE_UINT32 DEFAULT_MAX_THREAD_NUMBER = 100;
    static const ACE_UINT32 DEFAULT_TASK_ID = 10000;
    static const ACE_UINT64 MAX_TASK_ID = 4294967290; //4字节最大值4294967295

  public:

    //ModuleImpl function start
    ThreadPoolImpl();
    ThreadPoolImpl(ubp::platform::frame::ModuleContext *context);
    virtual ~ThreadPoolImpl(void);
    ACE_INT32 Init(void);
    ACE_INT32 Fini(void);
    //ModuleImpl function end


    virtual ACE_INT32 svc(void);

    virtual int close(u_long flags = 0);

    /* 将任务放入线程池执行 */
    virtual ACE_UINT64 PostRequest(WorkerRequest *request);

    virtual void SetMaxThread(ACE_INT32);

    /* 返回值：0-领导者，1-跟随者，2-工作中，3-准备就绪，4-停止 */
    virtual ACE_INT32 GetStatusFromId(ACE_UINT64 task_id);

    /* 杀掉任务挂死的线程 */
    virtual ACE_INT32 KillTask(ACE_UINT64 task_id);

    //virtual ACE_INT32 WaitTask(ACE_UINT64 task_id);

    /* 停止线程池 */
    virtual ACE_INT32 StopThreadPool(void);


  protected:
    /* 懒加载，启动并初始化线程池 */
    void LazyInit();
    ACE_INT32 FindTask(ACE_UINT64 task_id, ACE_thread_t &thread_id);

  private:
    ACE_INT32 ForkNewThread(void);
    ACE_INT64 PostExitRequest(void);
    ACE_UINT32 GetMaxThread(void);
    ACE_UINT32 GetMinThread(void);
    void InsertTaskMap(ACE_UINT64 task_id, ACE_thread_t tid);
    void EraseTaskMap(ACE_UINT64 task_id);

  private:
    ACE_INT32 schedule_time_;  /* 空闲线程停止前等待时间 */
    ACE_UINT32 min_thread_num_;  /* 申请、保持空闲的最小线程数 */
    ACE_UINT32 max_thread_num_;  /* 可申请的最大线程数 */
    LeaderFollower lf_;
    ACE_Activation_Queue activation_queue_;  /* 存放请求的队列 */
    bool                 shutdown_;  /* 停止线程池方法的控制开关 */
    bool                 running_;  /* 线程池运行状态 */
    ACE_UINT64 task_id_;
    ACE_Recursive_Thread_Mutex rwmutex_;    //用来保护activation_queue_的数据
    MapTask map_task_;
    ACE_Recursive_Thread_Mutex rwmutexMapTask_;//用来保护map_task_的数据

    /* 为了测试程序，放开
    LeaderFollower lf_;*/
};

//////////////////////////////////////////////////////////////////////////
typedef ACE_Unmanaged_Singleton<ThreadPoolImpl, ACE_Recursive_Thread_Mutex> ThreadPool_T;
THREAD_IMPORT_EXPORT_SINGLETON_DECLARE(
    ACE_Unmanaged_Singleton, ThreadPoolImpl, ACE_Recursive_Thread_Mutex)
    

/* 用于主动退出线程 */
class ExitRequest : public WorkerRequest
{
  public:
    virtual ACE_INT32 call(void)
    {
      //TODO:error code
      return -1300;
    }
};

}
}
}

#endif //PLATFORM_MODULES_THREAD_THREADPOOL_IMPL_HPP_
