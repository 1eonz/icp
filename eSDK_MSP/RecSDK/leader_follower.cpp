/********************************************************************
Copyright 2012,TD-Tech. Co., Ltd.
Filename:      leader_follower.cpp
Author:      XiaoLongguang
Created:       2012/07/23 11:00
Description:
*********************************************************************/

#include "leader_follower.hpp"
#include "threadpool_impl.hpp"

LeaderFollower::LeaderFollower(void) : current_leader_(0)
{

}

LeaderFollower::~LeaderFollower(void)
{
}

LF_Follower *LeaderFollower::MakeFollower(void)
{
  ACE_GUARD_RETURN(ACE_Recursive_Thread_Mutex, follower_mon, followers_lock_, 0);

  LF_Follower *fw;
  ACE_NEW_RETURN(fw, LF_Follower(leader_lock_), 0);
  followers_.enqueue_tail(fw);
  return fw;
}

ACE_INT32 LeaderFollower::BecomeLeader(void)
{
  ACE_GUARD_RETURN(ACE_Recursive_Thread_Mutex, leader_mon, leader_lock_, -1);

  if(LeaderActive() && current_leader_ != ACE_Thread::self())
  {
    while(LeaderActive())
    {
      SetStatus(TH_FOLLOWER);
      auto_ptr<LF_Follower> fw(MakeFollower());
      fw->wait();
    }
  }

  /* 将自己设置为领导者线程 */
  SetActiveLeader(ACE_Thread::self());
  SetStatus(TH_LEADER_ACTIVE);

  return 0;
}

ACE_INT32 LeaderFollower::ElectNewLeader(void)
{
  ACE_GUARD_RETURN(ACE_Recursive_Thread_Mutex, leader_mon, leader_lock_, -1);

  SetActiveLeader(0);

  if(!followers_.is_empty())
  {
    ACE_GUARD_RETURN(ACE_Recursive_Thread_Mutex, follower_mon, followers_lock_, -1);

    /* 获取待命的追随者线程 */
    LF_Follower *fw;
    if(followers_.dequeue_head(fw) != 0)
    {
      return -1;
    }

    return (fw->signal() == 0) ? 0 : -1;
  }

  return -1;
}

bool LeaderFollower::LeaderActive(void)
{
  return (current_leader_ != 0);
}

void LeaderFollower::SetActiveLeader(ACE_thread_t leader)
{
  current_leader_ = leader;
}

void LeaderFollower::SetWorktime(ACE_Time_Value work_time)
{
  //TODO:Iter19临时代码
#ifdef WIN32
  try
  {
#endif //WIN32
    ACE_GUARD(ACE_Recursive_Thread_Mutex, status_guard, status_lock_);
#ifdef WIN32
  }
  catch(...)
  {
    UBP_THREAD_INFO("LeaderFollower::SetWorktime exception");
    return ;
  }
#endif //WIN32

  LfThrStatusTime &info = map_status_time_[ACE_Thread::self()];
  info.working_tv = work_time;
}

void LeaderFollower::SetStatus(LfThrStatus status)
{
  ACE_GUARD(ACE_Recursive_Thread_Mutex, status_guard, status_lock_);
  LfThrStatusTime &info = map_status_time_[ACE_Thread::self()];
  switch(status)
  {
    case TH_READY:
      info.start_time = ACE_OS::gettimeofday();
      break;
    case TH_STOP:
      info.stop_time = ACE_OS::gettimeofday();
      break;
    case TH_WORKER:
      info.work_start = ACE_OS::gettimeofday();
      break;
    case TH_LEADER_ACTIVE:
    case TH_FOLLOWER:
      if(info.status == TH_WORKER)
      {
        info.work_time += ACE_OS::gettimeofday() - info.work_start;
      }
      break;
  }
  info.status = status;
}

const MapStatusTime &LeaderFollower::GetStatus(void) const
{
  return map_status_time_;
}

const float LeaderFollower::GetLoadRate(void) const
{
  ACE_Time_Value work_time, run_time;
  MapStatusTime::const_iterator iter;
  for(iter = map_status_time_.begin(); iter != map_status_time_.end(); ++iter)
  {
    if((*iter).second.status != TH_STOP)
    {
      work_time += (*iter).second.work_time;
      run_time += ACE_OS::gettimeofday() - (*iter).second.start_time;
    }
  }
  return (float)work_time.usec() / run_time.usec() * 100;
}

