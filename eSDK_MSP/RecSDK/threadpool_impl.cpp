/********************************************************************
Copyright 2012,TD-Tech. Co., Ltd.
Filename:      lf_threadpool.cpp
Author:      XiaoLongguang
Created:       2012/07/23 11:15
Description:
*********************************************************************/
#include "threadpool_impl.hpp"

#ifndef WIN32
#include <pthread.h>
#endif
#include "ubp_securityc.hpp"
using namespace ubp::platform::trace;
using namespace ubp::platform::frame;
using namespace ubp::platform::thread;

const std::string &ThreadPool::ModuleName(void)
{
  static std::string s_name = "ThreadPool";
  return s_name;
}


ThreadPool *ThreadPool::Instance(void)
{
  return ThreadPool_T::instance();
}

ThreadPoolImpl::ThreadPoolImpl(): Base(NULL),
  schedule_time_(DEFAULT_SCHEDULE_TIME),
  min_thread_num_(DEFAULT_MIN_THREAD_NUMBER),
  max_thread_num_(DEFAULT_MAX_THREAD_NUMBER),
  shutdown_(false), running_(false),
  task_id_(DEFAULT_TASK_ID)
{
}

ThreadPoolImpl::ThreadPoolImpl(ModuleContext *context) : Base(context),
  schedule_time_(DEFAULT_SCHEDULE_TIME),
  min_thread_num_(DEFAULT_MIN_THREAD_NUMBER),
  max_thread_num_(DEFAULT_MAX_THREAD_NUMBER),
  shutdown_(false), running_(false),
  task_id_(DEFAULT_TASK_ID)
{

}

ThreadPoolImpl::~ThreadPoolImpl(void)
{
  //StopThreadPool();
}

ACE_INT32 ThreadPoolImpl::Init()
{
  return UBP_THREAD_SUCCESS;
}

ACE_INT32 ThreadPoolImpl::Fini()
{
  StopThreadPool();
  UBP_THREAD_INFO("ThreadPool Fini success");
  return UBP_THREAD_SUCCESS;
}

ACE_INT32 ThreadPoolImpl::svc(void)
{
  char msg[256] = {0};
  //ACE_OS::sprintf(msg, "Thread %lx started,thread count[%d]"
   //               , ACE_Thread::self(), thr_count());
  sprintf_s(msg, sizeof(msg), "Thread %lx started,thread count[%d]"
	                 , ACE_Thread::self(), thr_count());
  UBP_THREAD_DEBUG(msg);

  /* 线程池开始运行 */
  running_ = true;

  lf_.SetStatus(TH_READY);

  while(running_)
  {
    lf_.BecomeLeader();

    /* 设置线程空闲时间，空闲线程将会自动退出 */
    ACE_Time_Value tv(schedule_time_);

    tv += ACE_OS::gettimeofday();

    /* 从队列获取下一个请求，并获得所有权 */
    std::auto_ptr<WorkerRequest> request;

    //TODO:Iter19临时代码
#ifdef WIN32
    try
    {
#endif //WIN32
      request.reset(dynamic_cast<WorkerRequest *>(activation_queue_.dequeue(&tv)));
#ifdef WIN32
    }
    catch(...)
    {
      UBP_THREAD_ERROR("ThreadPoolImpl::dequeue exception");
      //TODO::避免退出core
      while(1)
      {
        ACE_OS::sleep(10);
      }
    }
#endif //WIN32

    /* 长时间没有请求，dequeue超时返回 ???*/
    if(NULL == request.get())
    {
      /* 成功选择新的领导者，且工作线程数大于最少线程数 */
      if((lf_.ElectNewLeader() == 0) && (thr_count() > GetMinThread()))
      {
        break;  /* 结束当前线程 */
      }

      /* 工作线程数小于最少线程数，创建新的线程 */
      if(thr_count() < GetMinThread())
      {
		sprintf_s(msg, sizeof(msg), "ThreadPool is poor,%lx fork new thread,thread count[%d]"
			, ACE_Thread::self(), thr_count());
        UBP_THREAD_INFO(msg);

        ForkNewThread();
      }

      /* 继续担当领导者（优先成为领导者），或返回线程池等待 */
      continue;
    }

    /* 没有FOLLOW线程可成为领导者，或者线程池容量需要调整 */
    if((lf_.ElectNewLeader() != 0) && (thr_count() < GetMaxThread()))
    {
      /* 线程池未停止 */
      if(!shutdown_)
      {
		  /* 创建新的线程 */
		  sprintf_s(msg, sizeof(msg), "ThreadPool is not full,%lx fork new thread,thread count[%d]"
			  , ACE_Thread::self(), thr_count());
		  UBP_THREAD_INFO(msg);
		  ForkNewThread();
      }
    }

    lf_.SetStatus(TH_WORKER);
	sprintf_s(msg, sizeof(msg), "Thread %lx start to work for task[%d]"
		, ACE_Thread::self(), request->task_id_);
    UBP_THREAD_DEBUG(msg);

    InsertTaskMap(request->task_id_, ACE_Thread::self());
    ACE_Time_Value tv_start, tv_finish, tv_working;
    tv_start = ACE_OS::gettimeofday();

    ACE_INT32 result = request->call();
    if(!running_)
    {
      UBP_THREAD_INFO("ThreadPool is already down,just return");
      return -999;
    }

    tv_finish = ACE_OS::gettimeofday();
    tv_working = tv_finish - tv_start;
    lf_.SetWorktime(tv_working);

    EraseTaskMap(request->task_id_);

    /* 结束线程 */
    //TODO:error code
    if(result == -1300)
    {
      /* If received a ExitMethod, Notify the next Thread(if exists) to exit too. */
      if(thr_count() > 1)
      {
        //UBP_THREAD_INFO("+++To exit Thread ++++ ");
        PostExitRequest();
      }
      break;
    }
  }

  // 剩下最后一个线程，线程池停止
  if(thr_count() == 1)
  {
    running_ = false;
  }
  lf_.SetStatus(TH_STOP);


  //UBP_THREAD_DEBUG("LF_ThreadPool::svc Thread: " << ACE_Thread::self() << " stopped, "
  //    << thr_count()-1 << " working threads left." );
  //std::cout << "LF_ThreadPool::svc Thread: " << ACE_Thread::self() << " stopped, "
  //          << thr_count() - 1 << " working threads left." << std::endl;

  return UBP_THREAD_SUCCESS;
}

void ThreadPoolImpl::InsertTaskMap(ACE_UINT64 task_id, ACE_thread_t tid)
{
  ACE_WRITE_GUARD(ACE_Recursive_Thread_Mutex, mon2, rwmutexMapTask_);
  map_task_[task_id] = tid;
}

void ThreadPoolImpl::EraseTaskMap(ACE_UINT64 task_id)
{
  try
  {
    ACE_WRITE_GUARD(ACE_Recursive_Thread_Mutex, mon2, rwmutexMapTask_);
    map_task_.erase(task_id);
  }
  catch(...)
  {
    UBP_THREAD_INFO("ThreadPoolImpl::EraseTaskMap exception");
    return;
  }
}

/* 如果加THR_DETACHED，则到达wait()时线程会主动退出 */
void ThreadPoolImpl::LazyInit()
{
  if(!running_)
  {
    UBP_THREAD_INFO("ThreadPool LazyInit ...");
    shutdown_ = false;
    if(0 != activate(THR_NEW_LWP | THR_CANCEL_ENABLE | THR_CANCEL_ASYNCHRONOUS, min_thread_num_))
    {
      UBP_THREAD_ERROR("ThreadPool LazyInit: Active threads fail!");
    }
    running_ = true;
  }
}

ACE_INT32 ThreadPoolImpl::StopThreadPool(void)
{
  /* 线程池已停止 */
  if(!running_)
  {
    UBP_THREAD_INFO("ThreadPool is already stopped!");
    return UBP_THREAD_SUCCESS;
  }
  shutdown_ = true;
  /* 等待线程任务完成再关 */
  running_ = false;
  UBP_THREAD_INFO("ThreadPool will be canceled,thread count[" << thr_count() << "]");
  thr_mgr()->cancel_task(this, 1);

  ACE_Time_Value tm(2);
  ACE_UINT32 ret = thr_mgr()->wait(&tm, false, false);
  UBP_THREAD_WARN("StopThreadPool wait result : " << ret);
  return UBP_THREAD_SUCCESS;
}

ACE_UINT64 ThreadPoolImpl::PostRequest(WorkerRequest *request)
{
  ACE_WRITE_GUARD_RETURN(ACE_Recursive_Thread_Mutex, mon, rwmutex_, 0);
  UBP_THREAD_DEBUG("ThreadPool receive a new request");
  LazyInit();
  request->task_id_ = task_id_++;
  if(task_id_ > MAX_TASK_ID)
  {
    task_id_ = DEFAULT_TASK_ID;
  }

  UBP_THREAD_DEBUG("Current threadpool size : " << activation_queue_.method_count());
  activation_queue_.enqueue(request);
  UBP_THREAD_DEBUG("ThreadPool post a request with task[" << request->task_id_ << "] success");
  return request->task_id_;
}

ACE_INT32 ThreadPoolImpl::KillTask(ACE_UINT64 task_id)
{
  ACE_thread_t tid = 0;
  ACE_INT32 ret = FindTask(task_id, tid);
  if(ret == -1)
  {
    UBP_THREAD_WARN("KillTask error, can't find task_id:" << task_id);
    return UBP_FAIL;
  }

  UBP_THREAD_DEBUG("ThreadPool kill task[" << task_id << "],thread[" << std::hex << tid << "]");
  ret = thr_mgr()->cancel(tid, 1);

  if(ret != -1) //如果失败进去会挂住
  {
    UBP_THREAD_DEBUG("To join thread:" << std::hex << tid);
    ret = thr_mgr()->join(tid);
  }
  else
  {
    UBP_THREAD_WARN("Can't kill thread task_id:" << task_id << ",thread id:" <<
                    std::hex << tid);
  }
  return ret;
}

ACE_INT32 ThreadPoolImpl::FindTask(ACE_UINT64 task_id, ACE_thread_t &thread_id)
{
  ACE_READ_GUARD_RETURN(ACE_Recursive_Thread_Mutex, mon, rwmutexMapTask_, UBP_THREAD_FAIL);
  if(map_task_.find(task_id) != map_task_.end())
  {
    thread_id = map_task_[task_id];
    return UBP_THREAD_SUCCESS;
  }

  UBP_THREAD_DEBUG("ThreadPool find task[" << task_id << "] is not exist ");
  return UBP_THREAD_FAIL;
}

int ThreadPoolImpl::close(u_long flags)
{
  UBP_THREAD_INFO("Thread[" << std::hex << ACE_Thread::self() <<
                  "] is closed,thread count[" << std::dec << thr_count() << "]");
  return 0;
}
ACE_INT32 ThreadPoolImpl::GetStatusFromId(ACE_UINT64 task_id)
{
  /* 如果不在map中，表明任务未获取到线程执行，返回-1 */
  MapStatusTime status_time_list = lf_.GetStatus();
  if(map_task_.find(task_id) != map_task_.end())
  {
    LfThrStatusTime &info = status_time_list[map_task_[task_id]];
    return info.status;
  }
  return UBP_THREAD_FAIL;
}


ACE_INT32 ThreadPoolImpl::ForkNewThread(void)
{

  if(0 != activate(THR_NEW_LWP | THR_CANCEL_ENABLE | THR_CANCEL_ASYNCHRONOUS, 1, 1))
  {
    UBP_THREAD_ERROR("ForkNewThread: Active threads fail!");
  }
  else
  {
    UBP_THREAD_DEBUG("ForkNewThread success");
  }
  return UBP_THREAD_SUCCESS;
}

ACE_INT64 ThreadPoolImpl::PostExitRequest(void)
{
  return PostRequest(new ExitRequest);
}

ACE_UINT32 ThreadPoolImpl::GetMaxThread(void)
{
  return max_thread_num_;
}

ACE_UINT32 ThreadPoolImpl::GetMinThread(void)
{
  return min_thread_num_;
}

void ThreadPoolImpl::SetMaxThread(ACE_INT32 number)
{
  //  LazyInit();
  max_thread_num_ = number;
}

//创建一个实例
extern "C" MODULE_EXPORT
Module *CreateModule(ModuleContext *context)
{
  return new ThreadPoolImpl(context);
}
