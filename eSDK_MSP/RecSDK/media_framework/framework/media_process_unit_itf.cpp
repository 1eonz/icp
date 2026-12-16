#include "media_process_unit_itf.hpp"

#include <algorithm>
#include "boost/foreach.hpp"
#include "media_framework/common/media_trace.hpp"
#include "boost/format.hpp"
#include "boost/bind.hpp"

//void ubp::media::MediaProcessUnit::RegisterComsumer( P_MediaProcessUnit_T consumer )
//{
//    if (consumer == NULL)
//    {
//        return;
//    }
//
//    consumer->UnitType(BODY_UNIT);
//
//    consumer->source_= this;
//    consumers_.push_back(consumer);
//}

void ubp::media::MediaProcessUnit::RegisterComsumer( P_MediaProcessUnit_T consumer,int stream_id /*= CONST_DEFAULT_STREAM_ID*/ )
{
    if (consumer == NULL)
    {
        return;
    }

    consumer->UnitType(BODY_UNIT);
    consumer->source_= this;

    stream_consumers_map_[stream_id].push_back(consumer);
}

void ubp::media::MediaProcessUnit::PushData( P_MediaFrameWrapper_T frame )
{
    if (!frame)
    {
        return;
    }

    auto it = stream_consumers_map_.find(frame->GetMediaFrame()->stream_id);
    if (it == stream_consumers_map_.end())
    {
        if (stream_consumers_map_.size() == 1)
        {
            it = stream_consumers_map_.begin();
        }
        else
        {
            MEDIA_LOG_DEBUG("MediaProcessUnit::PushData:no consumer.stream_id = "<<frame->GetMediaFrame()->stream_id);
            return;
        }
    }

    std::vector<P_MediaProcessUnit_T>& consumers =  it->second;
    BOOST_FOREACH(P_MediaProcessUnit_T consumer,consumers)
    {
        if (consumer != NULL)
        {
            consumer->PullData(frame);
        }
    }
}

ubp::media::MediaProcessUnit::MediaProcessUnit()
    :is_init_(false),source_(NULL),time_out_flag_(false),unit_type_(HEAD_UNIT)
{
}

ubp::media::MediaProcessUnit::~MediaProcessUnit()
{
	// 这个地方会调用到虚函数, 屏蔽掉
	//mod by wangzheng for DTS2015071704656
	//MEDIA_LOG_INFO("wangzheng MediaProcessUnit::~MediaProcessUnit called");
	Fini();

	// 这里只是把标志位置一下, 资源的释放，由各个派生类的析构函数负责
	if (is_init_)
	{
		is_init_ = false;
	}
}

bool ubp::media::MediaProcessUnit::Init()
{
    is_init_ = OnInit();
    return is_init_;
}

void ubp::media::MediaProcessUnit::PullData( P_MediaFrameWrapper_T frame )
{
    cur_frame_ = frame;

    AfterGettingFrame();
}

void ubp::media::MediaProcessUnit::Fini()
{
    if (is_init_)
    {
        OnOver();
        is_init_ = false;
    }
}

void ubp::media::MediaProcessUnit::OnOver()
{
}

bool ubp::media::MediaProcessUnit::OnInit()
{
    return true;
}

int ubp::media::MediaProcessUnit::UnitType() const
{
    if (unit_type_ == BODY_UNIT && stream_consumers_map_.empty())
    {
        return TAIL_UNIT;
    }

    return unit_type_;
}


void ubp::media::MediaProcessFlow::TimeOut()
{
    BOOST_FOREACH(P_MediaProcessUnit_T unit,unit_vec_)
    {
        if (unit->TimeOutFlag())
        {
            unit->TimeOut();
        }
    }
}

void ubp::media::MediaProcessFlow::Action()
{
    BOOST_FOREACH(P_MediaProcessUnit_T unit,header_vec_)
    {
        unit->Action();
    }
}

void ubp::media::MediaProcessFlow::AddProcessUnit( P_MediaProcessUnit_T unit )
{
    if (unit->UnitType() == HEAD_UNIT)
    {
        header_vec_.push_back(unit);
    }

    unit_vec_.push_back(unit);
}

void ubp::media::MediaProcessFlow::RmvProcessUnit( P_MediaProcessUnit_T unit )
{
    std::vector<P_MediaProcessUnit_T>::iterator it = std::remove(begin(unit_vec_),end(unit_vec_),unit);
    unit_vec_.erase(it,end(unit_vec_));

    it = std::remove(begin(header_vec_),end(header_vec_),unit);
    header_vec_.erase(it,end(header_vec_));
}

ubp::media::P_MediaProcessUnit_T ubp::media::MediaProcessFlow::GetProcessUnit(const std::string &task_id)
{	

    std::vector<P_MediaProcessUnit_T>::const_iterator iter =
        std::find_if(unit_vec_.begin(), unit_vec_.end(), boost::BOOST_BIND(&MediaProcessUnit::IsSameTask, _1, task_id));

    if(unit_vec_.end() == iter)
    {
        MEDIA_LOG_ERROR("MediaProcessFlow::GetProcessUnit() task not existed.task id = " << task_id << ".");
        return NULL;
    }
	MEDIA_LOG_DEBUG("MediaProcessFlow::GetProcessUnit() find recfilesinkerprocessunit!");
    return *iter;	
}

ubp::media::P_MediaProcessUnit_T ubp::media::MediaProcessFlow::GetSameProcessUnit(ACE_INT64 caller, ACE_INT64 callee)
{	
    MEDIA_LOG_INFO("MediaProcessFlow::GetSameProcessUnit begin");
    for(auto iter = unit_vec_.begin(); iter < unit_vec_.end(); iter++)
    {
        MEDIA_LOG_DEBUG("MediaProcessFlow::GetSameProcessUnit find same caller callee, caller:"<<caller<<" callee:"<<callee
              <<" GetRecCaller:"<<(*iter)->GetRecCaller()
              <<" GetRecCallee:"<<(*iter)->GetRecCallee());
        
        if(((*iter)->GetRecCaller() == caller) && ((*iter)->GetRecCallee() == callee))
        {
            return *iter;
        }
    }
    MEDIA_LOG_INFO("MediaProcessFlow::GetSameProcessUnit not find same caller callee");
    return NULL;
}

ubp::media::MediaProcessFlow::MediaProcessFlow()
{
}

ubp::media::MediaProcessFlow::~MediaProcessFlow()
{
    Fini();
}

void ubp::media::MediaProcessFlow::Fini()
{
    BOOST_FOREACH(P_MediaProcessUnit_T unit,unit_vec_)
    {
        unit->Fini();
    }

    unit_vec_.clear();
    header_vec_.clear();
}

ubp::media::P_MediaProcessUnit_T ubp::media::SingleHeaderMediaProcessFlow::Head()
{
    P_MediaProcessUnit_T head;
    if (!unit_vec_.empty())
    {
        head = unit_vec_[0];
    }

    return head;
}

ubp::media::P_MediaProcessUnit_T ubp::media::SingleHeaderMediaProcessFlow::Tail()
{
    P_MediaProcessUnit_T tail;
    if (!unit_vec_.empty())
    {
        tail = unit_vec_[unit_vec_.size()-1];
    }
    return tail;
}

ubp::media::SingleHeaderMediaProcessFlow::~SingleHeaderMediaProcessFlow()
{
}

ubp::media::SingleHeaderMediaProcessFlow::SingleHeaderMediaProcessFlow( P_MediaProcessUnit_T head )
{
    PushBackProcessUnit(head);
}

void ubp::media::SingleHeaderMediaProcessFlow::PushBackProcessUnit( P_MediaProcessUnit_T unit )
{
    if (unit)
    {
        if (!unit_vec_.empty())
        {
            unit_vec_[unit_vec_.size() - 1]->RegisterComsumer(unit);
        }
        unit_vec_.push_back(unit);
    }
}

void ubp::media::SingleHeaderMediaProcessFlow::Fini()
{
    BOOST_FOREACH(P_MediaProcessUnit_T unit,unit_vec_)
    {
        unit->Fini();
    }

    unit_vec_.clear();
}

