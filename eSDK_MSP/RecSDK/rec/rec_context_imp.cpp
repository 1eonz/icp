#include "rec_context_imp.h"

#include <iostream>
#include "boost/format.hpp"
#include "boost/foreach.hpp"
#include "ace/Time_Value.h"
#include "ace/OS_NS_sys_time.h"
#include "ace/Guard_T.h"
#include "ace/Date_Time.h"

#include "ubp_assert.hpp"
//#include "platform/modules/util/utils.hpp"

#include "media_framework/common/media_macro.hpp"
#include "media_framework/pool/media_frame_wrapper.hpp"
#include "media_log.h"
#include "rec_process_unit.h"
#include "media_framework/cng/comfort_noise_generator.hpp"

#pragma warning(disable: 4355)

using namespace ubp::media;
using namespace ubp::dc::rec;
//using namespace ubp::platform::util;

std::string RecFileSessionInfo::GetFilePath() const
{
#if defined(WIN32)
	if (append_datetime_)
	{
#endif
		ACE_Date_Time date(ACE_OS::gettimeofday());
		std::string time_str =(boost::format("%4d%02d%02d_%02d%02d%02d%03d")
        %date.year()
        %date.month()
        %date.day()
        %date.hour()
        %date.minute()
        %date.second()
		%(date.microsec()/1000)).str();
		return (boost::format("%s/%s_%s.mp4")
        %dir_path_.c_str() 
        %base_file_name_.c_str() 
        %time_str.c_str()).str();
#if defined(WIN32)
	} else
	{
		return (boost::format("%s/%s.mp4")
        %dir_path_.c_str() 
        %base_file_name_.c_str()).str();
	}
#endif
}

RecFileSession::RecFileSession( RecFileSessionInfo* session_info)
    :active_(false),is_stop_(false),session_info_(*session_info)
{
    session_id_ = -1;
    frame_dump_unit_ = NULL;
}

bool RecFileSession::Init()
{
    frame_dump_unit_ = new MsPullMediaFrameUnit();
    P_MediaProcessUnit_T source_unit(frame_dump_unit_);
    if (!frame_dump_unit_->Init())
    {
        UBP_MEDIA_SDK_ERROR("RecFileSession::Init:frame_dump_unit_ init fail. session_id = "<<session_id_);
        return false;
    }
    
    /*P_MediaProcessUnit_T guess_frame_rate_unit(new GuessVideoFrameRateUnit(*this));
    if (!guess_frame_rate_unit->Init())
    {
    UBP_MEDIA_SDK_ERROR("RecFileSession::Init:guess_frame_rate_unit init fail. session_id = "<<session_id_);
    return false;
    }*/

    P_MediaProcessUnit_T sinker_unit(new DcFileSinkerProcessUnit(*this));
    if (!sinker_unit->Init())
    {
        UBP_MEDIA_SDK_ERROR("RecFileSession::Init:sinker_unit init fail. session_id = "<<session_id_);
        return false;
    }

    //source_unit->RegisterComsumer(guess_frame_rate_unit);
    source_unit->RegisterComsumer(sinker_unit);

    flow_.AddProcessUnit(source_unit);
    //flow_.AddProcessUnit(guess_frame_rate_unit);
    flow_.AddProcessUnit(sinker_unit);
	
    active_ = true;

	//[TDTECH-jinglai.li-20150314]{
	filefull_cb = NULL;
	video_session = NULL;
	//[TDTECH-jinglai.li-20150314]}
	
    return active_;
}

void RecFileSession::Fini()
{
    if (active_)
    {
        flow_.Fini();
    }
}

RecFileSession::~RecFileSession()
{
    Fini();
}

void RecFileSession::Dump( P_MediaFrameWrapper_T frame )
{
    if (frame == NULL)
    {
        return;
    }

    frame_dump_unit_->SetCurFrame(frame);
}

RecFileSessionFactory::RecFileSessionFactory()
    :cur_session_id_(0)
{
}

RecFileSession* RecFileSessionFactory::Create( RecFileSessionInfo* info )
{
    RecFileSession* session = new RecFileSession(info);
    session->session_id_ = cur_session_id_++;
    UBP_MEDIA_SDK_INFO("RecFileSessionFactory::Create rec session.session_id = "<<session->session_id_);
    return session;
}

RecFileSessionFactory& RecFileSessionFactory::Instance()
{
    static RecFileSessionFactory instance;
    return instance;
}

bool RecContext::Init()
{
    active_ = true;

    //启动录像线程
    event_.reset();
	// if (0 == task_.activate())
	curTask.detach();
	/*if (0 == curTask.detach())
    {
        UBP_MEDIA_SDK_INFO("RecContextTask start success");
        return true;
    }
    else
    {
        UBP_MEDIA_SDK_ERROR("RecContextTask start failed");
        active_ = false;
    }
*/
    return true;
}

void RecContext::Fini()
{
    if (!active_)
    {
        UBP_MEDIA_SDK_ERROR("RecContext::Fini:active is false.");
        return;
    }
    
    ACE_GUARD(ACE_Recursive_Thread_Mutex,mon,mutex_session_);
    std::map<int,P_RecFileSession_T>::iterator it = session_map_.begin();
    while(it != session_map_.end())
    {
        P_RecFileSession_T session = it->second;
        session->Stop();  //由录像线程负责删除session
        ++it;
    }

    //session_map_.clear();
    //bufferd_frames_.clear();

    active_ = false;
}

bool RecContext::StartSession( P_RecFileSession_T session )
{
    if (!session->Init())
    {
        UBP_MEDIA_SDK_ERROR("RecContext::StartSession:rec session init fail.");
        return false;
    }

    {
        ACE_GUARD_RETURN(ACE_Recursive_Thread_Mutex,mon,mutex_session_,false);
        std::map<int,P_RecFileSession_T>::iterator it = session_map_.find(session->SessionId());
        if (it != session_map_.end())
        {
            UBP_MEDIA_SDK_ERROR("RecContext::StartSession:rec session exists.");
            return false;
        }

        session_map_.insert(std::make_pair(session->SessionId(),session));
    }
    
    {
        MEDIA_FRAME_VEC_T vec;
        ACE_GUARD_RETURN(ACE_Recursive_Thread_Mutex,mon,mutex_framebuf_,false);
        bufferd_frames_.insert(std::make_pair(session->SessionId(),vec));
        UBP_MEDIA_SDK_INFO("RecContext::StartSession:add buffer SessionId = "<<session->SessionId());
    }

    Print();
    return true;
}

void RecContext::StopSession( int session_id )
{   
    ACE_GUARD(ACE_Recursive_Thread_Mutex,mon,mutex_session_);
    std::map<int,P_RecFileSession_T>::iterator session_it  = session_map_.find(session_id);
    if (session_it != session_map_.end())
    {
        P_RecFileSession_T session = session_it->second;
        StopSession(session);
    }
}

void RecContext::StopSession( P_RecFileSession_T session )
{
    if (session != NULL)
    {
        session->Stop();
    }
}

void RecContext::BufferedFrame( FrameData* frame,RtpRecvDataCallBackSession* session_info )
{
    if(!session_info)
    {
        return;
    }

    if(session_info->session_id == -1)
    {
        UBP_MEDIA_SDK_WARN("RecContext::BufferedFrame:session_info invalid.");
        return;
    }

    P_MediaFrameWrapper_T media_frame = MediaFrameFactory::Instance().CreateFrame(frame->len);
    if (media_frame == NULL)
    {
        UBP_MEDIA_SDK_ERROR("RecContext::BufferedFrame:CreateFrame fail.");
        return;
    }

    char* data = frame->data;
    int len = frame->len;
    if(session_info->media_type == ENUM_VIDEO_H264 || session_info->media_type == ENUM_VIDEO_H265)
	{
        if (len<4)
        {
            UBP_MEDIA_SDK_WARN("RecContext::BufferedFrame:no data frame.");
            return;
        }
	}

    UBP_SAFE_MEMCPY_S(media_frame->GetMediaFrame()->p_data,data,len);
    media_frame->GetMediaFrame()->media_type = session_info->media_type;
    media_frame->GetMediaFrame()->stream_id = session_info->stream_id;
    media_frame->GetMediaFrame()->len = len;
    media_frame->GetMediaFrame()->rtp_timestamp = frame->rtp_timestamp;

    ACE_GUARD(ACE_Recursive_Thread_Mutex,mon,mutex_framebuf_);
    std::map<int,MEDIA_FRAME_VEC_T>::iterator it = bufferd_frames_.find(session_info->session_id);
    if (it != bufferd_frames_.end())
    {
        MEDIA_FRAME_VEC_T& buffer = it->second;
        buffer.push_back(media_frame);
        UBP_MEDIA_SDK_DEBUG("RecContext::BufferedFrame media_frame added.media_type = "<<session_info->media_type
            <<" rtp_timestamp ="<<frame->rtp_timestamp<<" len="<<frame->len);

        event_.signal();
    }
    else
    {
        UBP_MEDIA_SDK_ERROR("RecContext::BufferedFrame media_frame failed.session_id = "<<session_info->session_id<<" size ="<<bufferd_frames_.size()<<" isempty ="<<bufferd_frames_.empty());
        Print();
    }
}

bool ubp::dc::rec::RecContext::PullFrame( std::map<int, MEDIA_FRAME_VEC_T>& bufferd_frames )
{
    bool has_frame = false;
    bufferd_frames.clear();
    {
        ACE_GUARD_RETURN(ACE_Recursive_Thread_Mutex,mon,mutex_framebuf_,false);
        if (bufferd_frames_.empty())
        {
            return false;
        }
       
        for(std::map<int,MEDIA_FRAME_VEC_T>::iterator it = bufferd_frames_.begin();it != bufferd_frames_.end();++it)
        {
            MEDIA_FRAME_VEC_T& frame_vec = it->second;
            bufferd_frames[it->first] = frame_vec;
            if (!frame_vec.empty())
            {
                has_frame = true;
            }
            frame_vec.clear();
        }
    }
    
    if (has_frame)
    {
        event_.reset();
    }
    return has_frame;
}

void RecContext::Dump()
{
    std::map<int,MEDIA_FRAME_VEC_T> bufferd_frames;
    if (!PullFrame(bufferd_frames))
    {
#ifndef FFMPEG_UPDATE_5_X_X	
		UBP_MEDIA_SDK_INFO("!PullFrame(bufferd_frames)");
#else
        UBP_MEDIA_SDK_DEBUG("!PullFrame(bufferd_frames)");
#endif
        return;
    }
    for(std::map<int,MEDIA_FRAME_VEC_T>::iterator it = bufferd_frames.begin();it != bufferd_frames.end();++it)
    {
        MEDIA_FRAME_VEC_T& frame_vec = it->second;
        int session_id = it->first;

        if (frame_vec.empty())
        {
            continue;
        }

        ACE_GUARD(ACE_Recursive_Thread_Mutex,mon,mutex_session_);
        std::map<int,P_RecFileSession_T>::iterator session_it  = session_map_.find(session_id);
        if (session_it != session_map_.end())
        {
            P_RecFileSession_T session = session_it->second;
            BOOST_FOREACH(P_MediaFrameWrapper_T frame,frame_vec)
            {
                session->Dump(frame);
            }
        }
        frame_vec.clear();
    }
}

void RecContext::Process()
{
	UBP_MEDIA_SDK_INFO("RecContext::Process() enter");
    const ACE_Time_Value max_wait_time(0,200000); //最多等200ms
    while (active_)
    {
        event_.wait(&max_wait_time,0);
        
        Dump();    //数据存储
        RmvSession();  //删除SESSION
    } 

    //RecContext Fini
    Dump();    //数据存储
    RmvSession();  //删除SESSION
}

void RecContext::RmvSession()
{
    ACE_GUARD(ACE_Recursive_Thread_Mutex,mon,mutex_session_);
    std::map<int,P_RecFileSession_T>::iterator session_it  = session_map_.begin();
    while (session_it != session_map_.end())
    {
        P_RecFileSession_T session = session_it->second;
        if (session && session->IsStop())
        {
            //获取缓存的帧
            MEDIA_FRAME_VEC_T frame_vec;
            {
                ACE_GUARD(ACE_Recursive_Thread_Mutex,mon,mutex_framebuf_);
                std::map<int,MEDIA_FRAME_VEC_T>::iterator it = bufferd_frames_.find(session->SessionId());
                if (it != bufferd_frames_.end())
                {
                    frame_vec.swap(bufferd_frames_[session->SessionId()]);
                    bufferd_frames_.erase(it); //清除buffer

                    UBP_MEDIA_SDK_INFO("RecContext::RmvSession:rmv buffer SessionId = "<<session->SessionId());
                }
            }

            BOOST_FOREACH(P_MediaFrameWrapper_T frame,frame_vec)
            {
                session->Dump(frame);
            }

            frame_vec.clear();

            //删除session
            session->Fini();
            session_map_.erase(session_it++);

            Print();
        }
        else
        {
            ++session_it;
        }
    }
}

bool InitRecContext(std::string rec_path)
{
#ifdef _BYPASS_MEDIA
    return true;
#else

	UBP_MEDIA_SDK_INFO("InitRecContext enter");
    //初始化对象工厂，不使用对象池实现
    MediaFrameFactory::Instance().SetFactoryImp(new ubp::media::MediaFrameCommonFactoryImp());
    if (!MediaFrameFactory::Instance().Init())
    {
        UBP_MEDIA_SDK_ERROR("MediaFrameFactory init fail");
        return false;
    }

    //初始化CNG组件，固定从en_us中读取
    //std::string rec_path = /*Utils::GetUBPRootPath() + */"/res/en_us/media";
    UBP_MEDIA_SDK_INFO("AmrCNG_T init media rec_path = " << rec_path.c_str());
    if (!AmrCNG_T::instance()->Init(rec_path))
    {
        UBP_MEDIA_SDK_ERROR("AmrCNG_T init fail");
        //return false;
    }

    //初始化录像上下文
	if (RecContext_T::instance() == NULL)
	{
		return false;
	}

    if (!RecContext_T::instance()->Init())
    {
        UBP_MEDIA_SDK_ERROR("RecContext_T init fail");
        return false;
    }

    UBP_MEDIA_SDK_INFO("RecContext ready for work");
    return true;
#endif
}


void ExitRecContext()
{
#ifdef _BYPASS_MEDIA
    return;
#else
    UBP_MEDIA_SDK_INFO("ExitRecContext stoping now");
	if (RecContext_T::instance())
	{
		RecContext_T::instance()->Fini();
	}
    MediaFrameFactory::Instance().Fini();
    AmrCNG_T::instance()->Fini();
    ACE_OS::sleep(1); //wait thread exit
    AmrCNG_T::close();
    UBP_MEDIA_SDK_INFO("ExitRecContext exit");
#endif
}

ubp::dc::rec::RecContext::~RecContext()
{
    Fini();
}

ubp::dc::rec::RecContext::RecContext()
    :active_(false),task_(*this), mytest(), curTask(&RecContext::Process, this)
{

}

void ubp::dc::rec::RecContext::Print()
{
    //prine session_map_
    {
        UBP_MEDIA_SDK_INFO("Print session_map_ now");
        ACE_GUARD(ACE_Recursive_Thread_Mutex,mon,mutex_session_);
        std::map<int,P_RecFileSession_T>::iterator session_it  = session_map_.begin();
        while (session_it != session_map_.end())
        {
            P_RecFileSession_T session = session_it->second;
            UBP_MEDIA_SDK_INFO("session_map session_id: SessionId = "<<session->SessionId());
            ++session_it;
        }
    }

    {
        ACE_GUARD(ACE_Recursive_Thread_Mutex,mon,mutex_framebuf_);
        UBP_MEDIA_SDK_INFO("Print bufeer_map now");
        std::map<int, MEDIA_FRAME_VEC_T>::iterator it = bufferd_frames_.begin();
        while(it != bufferd_frames_.end())
        {
            UBP_MEDIA_SDK_INFO("bufferd_frames_ session_id: SessionId = "<<it->first);
            ++it;
        }
    }
}


ubp::dc::rec::RecFileSessionInfo::~RecFileSessionInfo()
{

}

ubp::dc::rec::RecFileSessionInfo::RecFileSessionInfo( std::string dir_path, std::string base_file_name, int max_file_size /*= 256 * CONST_1M*/, int payload_type
#if defined(WIN32)
, bool append_datetime
#endif
)
    :dir_path_(dir_path),base_file_name_(base_file_name),max_file_size_(max_file_size),payload_type_(payload_type)
#if defined(WIN32)
	,append_datetime_(append_datetime)
#endif
{

}

ubp::dc::rec::RecFileSessionInfo::RecFileSessionInfo( const RecFileSessionInfo& info )
    :dir_path_(info.dir_path_),base_file_name_(info.base_file_name_),
	max_file_size_(info.max_file_size_),payload_type_(info.payload_type_)
#if defined(WIN32)
	,append_datetime_(info.append_datetime_)
#endif
{

}

int ubp::dc::rec::myTaskTest::svc(void)
{
	while (1) {
		UBP_MEDIA_SDK_INFO("myTaskTest begin++++++++++++++++++++++++++++");
		Sleep(50);
	}
	return 0;
}

int ubp::dc::rec::RecContextTask::svc( void )
{
    UBP_MEDIA_SDK_INFO("RecContextTask begin");
    context_.Process();
    UBP_MEDIA_SDK_INFO("RecContextTask end");
    return 0;
}

ubp::dc::rec::RecContextTask::RecContextTask( RecContext& context )
    :context_(context)
{

}
