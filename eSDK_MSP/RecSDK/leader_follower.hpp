/********************************************************************
Copyright 2012,TD-Tech. Co., Ltd.
Filename:      leader_follower.hpp
Author:      XiaoLongguang
Created:       2012/07/23 11:00
Description:
*********************************************************************/

#ifndef  PLATFORM_MODULES_THREAD_LEADER_FOLLOWER_HPP_
#define  PLATFORM_MODULES_THREAD_LEADER_FOLLOWER_HPP_

#include <map>
#include <ace/Synch.h>
#include <ace/Task.h>
#include <ace/Condition_T.h>


/* 线程状态 */
enum LfThrStatus
{
  TH_LEADER_ACTIVE,
  TH_FOLLOWER,
  TH_WORKER,
  TH_READY,
  TH_STOP,
};

struct LfThrStatusTime
{
  LfThrStatus    status;
  ACE_Time_Value working_tv;
  ACE_Time_Value start_time;
  ACE_Time_Value stop_time;
  ACE_Time_Value work_start;
  ACE_Time_Value work_time;
};

typedef std::map<ACE_thread_t, LfThrStatusTime>  MapStatusTime;


/* 追随者标记 */
class LF_Follower
{
  public:
    LF_Follower(ACE_Recursive_Thread_Mutex &leader_lock) : cond_(leader_lock)
    {
      owner_ = ACE_Thread::self();
    }
    ACE_INT32 wait(void)
    {
      return cond_.wait();
    }
    ACE_INT32 signal(void)
    {
      return cond_.signal();
    }
    ACE_thread_t owner(void)
    {
      return owner_;
    }
  private:
    ACE_Condition<ACE_Recursive_Thread_Mutex> cond_;
    ACE_thread_t owner_;

};

/* 领导者-追随者线程池模式 */
class LeaderFollower
{
  public:
    LeaderFollower(void);
    ~LeaderFollower(void);

  public:
    LF_Follower *MakeFollower(void);
    ACE_INT32   BecomeLeader(void);
    ACE_INT32   ElectNewLeader(void);
    bool        LeaderActive(void);
    void        SetActiveLeader(ACE_thread_t leader);

  private:
    ACE_Unbounded_Queue<LF_Follower *>  followers_;
    ACE_Recursive_Thread_Mutex                    followers_lock_;
    ACE_Recursive_Thread_Mutex                    leader_lock_;
    ACE_thread_t                        current_leader_;


    /* 线程池状态监控 */
  public:
    const MapStatusTime &GetStatus(void) const;
    void SetStatus(LfThrStatus status);

    /* 暂时保留 */
    const float GetLoadRate(void) const;
    void SetWorktime(ACE_Time_Value work_time);

  private:
    MapStatusTime map_status_time_;
    ACE_Recursive_Thread_Mutex    status_lock_;

    /* 为了测试程序，放开
    public:
      MapStatusTime map_status_time_;*/
};

#endif //PLATFORM_MODULES_THREAD_LEADER_FOLLOWER_HPP_
