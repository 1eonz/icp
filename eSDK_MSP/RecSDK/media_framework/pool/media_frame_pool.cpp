#include "media_frame_pool.hpp"

#include <iostream>
#include <algorithm>

#include "ubp_assert.hpp"

#include "ubp_svc_env.hpp"
#include "media_framework/common/media_trace.hpp"

using namespace ubp::media;
using namespace ubp::object_pool;

ubp::media::MediaFrameVersionCtrlPool::MediaFrameVersionCtrlPool(ubp::object_pool::PoolableObjFactoryItf<MediaFrame> *factory, unsigned int init_num, unsigned int increasement, int pool_id)
    : ObjPoolItf<MediaFrame>(factory),
      init_num_(init_num),
      inc_num_(increasement),
      pool_id_(pool_id),
      cur_ver_(-1),
      max_ver_(-1),
      check_round_(0)
{
  // std::stringstream ss;
   // ss << " [MediaFrameVersionCtrlPool" << "_" << pool_id_ << "]";
   // debug_str_ = ss.str();
}

ubp::media::MediaFrameVersionCtrlPool::~MediaFrameVersionCtrlPool()
{
    try
    {
        Close();
    }
    catch(...)
    {
    }
}

MediaFrame *ubp::media::MediaFrameVersionCtrlPool::BorrowObject()
{
    MediaFrame *obj = NULL;

    ACE_GUARD_RETURN(ACE_Recursive_Thread_Mutex, mon, mutex_, NULL);
    auto it =  ver_obj_container_.begin();
    while(it != ver_obj_container_.end())
    {
        P_MEDIA_FRAME_LIST list = it->second;
        UBP_ASSERT(list != NULL && "BorrowObject ver list is null.");

        if(list->empty())
        {
            ++it;
        }
        else
        {
            obj = list->front();
            list->pop_front();
            return obj;
        }
    }

    //
    MEDIA_LOG_INFO("MediaFrameVersionCtrlPool::BorrowObject:no obj in pool now.AddObject now.curversion = " << cur_ver_ << debug_str_.c_str());
    AddObject();
    auto iter = ver_obj_container_.find(cur_ver_);
    //UBP_ASSERT(iter != ver_obj_container_.end() && "can not find cur ver list");
    if(iter != ver_obj_container_.end())
    {
        P_MEDIA_FRAME_LIST list = iter->second;
        if(list->empty())
        {
            MEDIA_LOG_ERROR("MediaFrameVersionCtrlPool::BorrowObject:no obj in pool after AddObject." << debug_str_.c_str());
            return NULL;
        }
        else
        {
            obj = list->front();
            list->pop_front();
            return obj;
        }
    }

    return NULL;
}

void ubp::media::MediaFrameVersionCtrlPool::ReturnObject(MediaFrame *obj)
{
    if(!ValidObject(obj))
    {
        MEDIA_LOG_ERROR("MediaFrameVersionCtrlPool::ReturnObject::not my obj." << debug_str_.c_str());
        return;
    }

    ACE_GUARD(ACE_Recursive_Thread_Mutex, mon, mutex_);
    int version = obj->Version();
    if(version > cur_ver_)   //impossible
    {
        MEDIA_LOG_WARN("MediaFrameVersionCtrlPool::ReturnObject::obj ver max than cur_ver_.objversion = " <<
                       version << " cur_ver = " << cur_ver_ << " max_ver = " << max_ver_ << debug_str_.c_str());
    }

    //try to ReturnObject
    auto iter = ver_obj_container_.find(version);
    if(iter != ver_obj_container_.end())
    {
        obj->ReSet();
        auto ver_obj_list = iter->second;
        ver_obj_list->push_back(obj);
    }
    else
    {
        MEDIA_LOG_ERROR("MediaFrameVersionCtrlPool::ReturnObject fail.objversion = " <<
                        version << " cur_ver = " << cur_ver_ << " max_ver = " << max_ver_ << debug_str_.c_str());
    }
}

void ubp::media::MediaFrameVersionCtrlPool::AddObject()
{
    if(!IsOpen())
    {
        MEDIA_LOG_ERROR("MediaFrameVersionCtrlPool::AddObject:pool not opened" << debug_str_.c_str());
        return;
    }

    if(IsClose())
    {
        MEDIA_LOG_ERROR("MediaFrameVersionCtrlPool::AddObject:pool has closed." << debug_str_.c_str());
        return;
    }

    UBP_ASSERT(cur_ver_ >= 0 && "AddObject:cur_ver_ is invalid.");

    ACE_GUARD(ACE_Recursive_Thread_Mutex, mon, mutex_);
    P_MEDIA_FRAME_LIST ver_obj_list(new MEDIA_FRAME_LIST);
    for(unsigned int i = 0; i < inc_num_; ++i)
    {
        MediaFrame *obj = obj_factory_->MakeObj();
        if(obj == NULL)
        {
        	auto iter = ver_obj_list->begin();
        	while(iter != ver_obj_list->end())
        	{
        		obj_factory_->DestoryObj(*iter);
        		iter = ver_obj_list->erase(iter);
        	}
            MEDIA_LOG_ERROR("MediaFrameVersionCtrlPool::AddObject:obj_factory_ MakeObj fail." << debug_str_.c_str());
            return;
        }

        obj->Version(cur_ver_ + 1);
        obj->PoolId(pool_id_);
        ver_obj_list->push_back(obj);
    }

    if(!ver_obj_list->empty())
    {
        ++cur_ver_;
        if(max_ver_ < cur_ver_)
        {
            max_ver_ = cur_ver_;
        }
        ver_obj_container_.insert(std::make_pair(cur_ver_, ver_obj_list));
        check_round_ = 0;
        MEDIA_LOG_INFO("MediaFrameVersionCtrlPool::AddObject success.cur_ver = " << cur_ver_ << debug_str_.c_str()<<" "<<ToString().c_str());
    }else {
    	MEDIA_LOG_ERROR("MediaFrameVersionCtrlPool::AddObject fail, cur_ver=" << cur_ver_ << debug_str_.c_str() << "," << ToString().c_str());
    }
}

bool ubp::media::MediaFrameVersionCtrlPool::OnOpen()
{
    UBP_ASSERT(obj_factory_ != NULL && "MediaFrameVersionCtrlPool::OnOpen obj_factory_ is null.");
    UBP_ASSERT(!IsClose() && "MediaFrameVersionCtrlPool is close,can not reopen.");
    UBP_ASSERT(ver_obj_container_.empty() && "MediaFrameVersionCtrlPool is not empty before open.");

    if(obj_factory_ == NULL)
    {
        return false;
    }

    P_MEDIA_FRAME_LIST ver_obj_list(new MEDIA_FRAME_LIST);
    for(unsigned int i = 0; i < init_num_; ++i)
    {
        MediaFrame *obj = obj_factory_->MakeObj();
        if(obj == NULL)
        {
        	auto iter = ver_obj_list->begin();
        	while(iter != ver_obj_list->end())
        	{
        		obj_factory_->DestoryObj(*iter);
        		iter = ver_obj_list->erase(iter);
        	}
            MEDIA_LOG_ERROR("MediaFrameVersionCtrlPool::OnOpen:obj_factory_ MakeObj fail.");
            return false;
        }
        obj->Version(cur_ver_ + 1);
        obj->PoolId(pool_id_);
        ver_obj_list->push_back(obj);
    }

    if(!ver_obj_list->empty())
    {
        ++cur_ver_;
        if(max_ver_ < cur_ver_)
        {
            max_ver_ = cur_ver_;
        }
        ver_obj_container_.insert(std::make_pair(cur_ver_, ver_obj_list));
    }
    else
    {
        MEDIA_LOG_ERROR("MediaFrameVersionCtrlPool::OnOpen:open pool fail.");
        return false;
    }

    MEDIA_LOG_INFO("MediaFrameVersionCtrlPool::OnOpen:open pool success.obj initnum = " << init_num_ << " " << debug_str_.c_str());
    return true;
}

void ubp::media::MediaFrameVersionCtrlPool::OnClose()
{
    ACE_GUARD(ACE_Recursive_Thread_Mutex, mon, mutex_);
    auto it =  ver_obj_container_.begin();
    while(it != ver_obj_container_.end())
    {
        P_MEDIA_FRAME_LIST list = it->second;

        auto list_it =  list->begin();
        while(list_it != list->end())
        {
            MediaFrame *frame = *list_it;
            if(frame != NULL)
            {
                delete frame;
            }

            list_it = list->erase(list_it);
        }

        ver_obj_container_.erase(it++);
        --cur_ver_;
    }
}

bool ubp::media::MediaFrameVersionCtrlPool::ValidObject(MediaFrame *obj)
{
    if(obj == NULL)
    {
        return false;
    }

    return (obj->PoolId() == pool_id_);
}

void ubp::media::MediaFrameVersionCtrlPool::ReleaseObject()
{
    if(cur_ver_ < 1)
    {
        return;
    }

    {
        ACE_GUARD(ACE_Recursive_Thread_Mutex, mon, mutex_);

        auto iter = ver_obj_container_.find(cur_ver_);
        if(iter != ver_obj_container_.end())
        {
            auto ver_obj_list = iter->second;
            auto list_iter = ver_obj_list->begin();
            while(list_iter != ver_obj_list->end())
            {
                obj_factory_->DestoryObj(*list_iter);
                list_iter = ver_obj_list->erase(list_iter);
            }
        }
        else  //impossible
        {
            MEDIA_LOG_ERROR("MediaFrameVersionCtrlPool::ReleaseObject fail." << " cur_ver = " << cur_ver_ << " max_ver = " << max_ver_ << debug_str_.c_str());
        }

        ver_obj_container_.erase(iter);
        --cur_ver_;

        MEDIA_LOG_DEBUG("MediaFrameVersionCtrlPool::ReleaseObject success." << " cur_ver = " << cur_ver_ << " max_ver = " << max_ver_ << debug_str_.c_str());
    }

    MEDIA_LOG_INFO("MediaFrameVersionCtrlPool::ReleaseObject version = " << cur_ver_ << debug_str_.c_str());
}


void ubp::media::MediaFrameVersionCtrlPool::Check()
{
    const int max_idle_rounds = 200;
    
    if(!IsOpen())
    {
       return;
    }

    if(IsClose())
    {
       return;
    }

    if (cur_ver_ < 1) 
    {
        return;
    }
    
    //连续10次，检查到最高版本的对象是满的，就释放最高版本
    ACE_GUARD(ACE_Recursive_Thread_Mutex, mon, mutex_);
    auto iter = ver_obj_container_.find(cur_ver_);
    UBP_ASSERT(iter!=ver_obj_container_.end() && "cur_ver_ is invalid");

    if (iter != ver_obj_container_.end())
    {
        P_MEDIA_FRAME_LIST frame_list = iter->second;
        if (frame_list->size() == inc_num_)
        {
            check_round_++;
        }
        else
        {
            check_round_ = 0;
        }
    }
        
    if (check_round_ == max_idle_rounds)
    {
        MEDIA_LOG_DEBUG("MediaFrameVersionCtrlPool::max_ver obj is idle more than 10 times.now free some obj."<<ToString().c_str());
        ReleaseObject();
        MEDIA_LOG_DEBUG("MediaFrameVersionCtrlPool::max_ver obj is idle.after free some obj"<<ToString().c_str());
        check_round_ = 0;
    }
    else
    {
        MEDIA_LOG_DEBUG("MediaFrameVersionCtrlPool::max_ver obj is idle."<<ToString().c_str());
    }
}

std::string ubp::media::MediaFrameVersionCtrlPool::ToString()
{
   /* std::stringstream ss;
    ss<<"MediaFrameVersionCtrlPool info:pool_id ="<<pool_id_<<"cur_ver = "<<cur_ver_
        <<"max_ver = "<<max_ver_<<" init_num = "<<init_num_<<" inc_num = "<<inc_num_
        <<" check_round ="<<check_round_;

    return ss.str();*/

	return "";
}


bool ubp::media::MediaFramePoolFactoryImp::Init()
{
    if(active_)
    {
        return true;
    }
    //init
    if (!InitObjFactoty())
    {
        return false;
    }

    if ( !InitObjPool())
    {
        return false;
    }
    
    using ubp::platform::thread::ThreadPool;
    ThreadPool *thread_pool = ubp::platform::thread::ThreadPool::Instance();
    if (thread_pool==NULL)
    {
        MEDIA_LOG_ERROR("MediaFrameFactory::Init::load thread pool failed.");
        return false;
    }

    monitor_task_ = new PoolMonitorTask(*this);
    thread_pool->PostRequest(monitor_task_);

    active_ = true;
    return active_;
}

void ubp::media::MediaFramePoolFactoryImp::Fini()
{
    if(!active_)
        return;

    if (monitor_task_)
    {
        monitor_task_->Stop();
    }

    //�������ֳ���ȫ���⣬monitor_task_���ܻ������ʧЧ
    //all_obj_pool_.clear();
    //all_obj_factory_.clear();
    active_ = false;
}

//!!!注意，别乱改，弄清楚了再改
struct PoolMagicInfo
{
    int size_start;
    int pool_id;
    int factory_id;
    int data_size;
    unsigned int init_num;
    unsigned int inc_num;
};

const int CONST_1K = 1024;
static PoolMagicInfo OBJECT_POOL_MAGIC_MAP[] ={
    {1           , -1, -1, -1,0,0},           //nopool  factory 0
    {CONST_1K+1  ,  0, 0, CONST_1K*2,128,256},           //pool 1  factory<2048> 1
    {CONST_1K*2+1,  1, 1, CONST_1K*4,128,256},           //pool 2  factory<4096> 2
    {CONST_1K*4+1,  2, 2, CONST_1K*8,128,256},           //pool 3  factory<5132> 3
    {CONST_1K*8+1,  3, 3, CONST_1K*16,128,256},           //pool 4  factory 4
    {CONST_1K*16+1, 4, 4, CONST_1K*32,128,256},       //pool 5  factory 5
    {CONST_1K*32+1, 5, 5, CONST_1K*64,128,256},       //pool 5  factory 5
    {CONST_1K*64+1, 6, 6, CONST_1K*128,128,64},       //pool 6  factory 6
    {CONST_1K*128+1,7, 7, CONST_1K*256,128,64},     //pool 7  factory 7
    {CONST_1K*256+1,8, 8, CONST_1K*512,128,64},     //pool 8  factory 8
    {CONST_1K*512+1,9, 9, CONST_1K*1024,128,64},     //pool 9  factory 9
    {CONST_1K*1024+1,-1,-1, -1,0,0}       //nopool  factory 0
};

const int POOL_END_INDEX = sizeof(OBJECT_POOL_MAGIC_MAP)/sizeof(PoolMagicInfo);

bool ubp::media::MediaFramePoolFactoryImp::InitObjFactoty()
{
    P_BaseMediaFramePoolableObjFactory_T factory_0(new PoolableMediaFrameFactory<CONST_1K*2>(0));
    P_BaseMediaFramePoolableObjFactory_T factory_1(new PoolableMediaFrameFactory<CONST_1K*4>(1));
    P_BaseMediaFramePoolableObjFactory_T factory_2(new PoolableMediaFrameFactory<CONST_1K*8>(2));
    P_BaseMediaFramePoolableObjFactory_T factory_3(new PoolableMediaFrameFactory<CONST_1K*16>(3));
    P_BaseMediaFramePoolableObjFactory_T factory_4(new PoolableMediaFrameFactory<CONST_1K*32>(4));
    P_BaseMediaFramePoolableObjFactory_T factory_5(new PoolableMediaFrameFactory<CONST_1K*64>(5));
    P_BaseMediaFramePoolableObjFactory_T factory_6(new PoolableMediaFrameFactory<CONST_1K*128>(6));
    P_BaseMediaFramePoolableObjFactory_T factory_7(new PoolableMediaFrameFactory<CONST_1K*256>(7));
    P_BaseMediaFramePoolableObjFactory_T factory_8(new PoolableMediaFrameFactory<CONST_1K*512>(8));
    P_BaseMediaFramePoolableObjFactory_T factory_9(new PoolableMediaFrameFactory<CONST_1K*1024>(9));


    all_obj_factory_.push_back(factory_0);
    all_obj_factory_.push_back(factory_1);
    all_obj_factory_.push_back(factory_2);
    all_obj_factory_.push_back(factory_3);
    all_obj_factory_.push_back(factory_4);
    all_obj_factory_.push_back(factory_5);
    all_obj_factory_.push_back(factory_6);
    all_obj_factory_.push_back(factory_7);
    all_obj_factory_.push_back(factory_8);
    all_obj_factory_.push_back(factory_9);

    return true;
}

bool ubp::media::MediaFramePoolFactoryImp::InitObjPool()
{
    UBP_ASSERT(all_obj_factory_.size() >=9 && "ObjFactoty not init.");

    for (int i = 0; i<POOL_END_INDEX; ++i)
    {
        const PoolMagicInfo& info = OBJECT_POOL_MAGIC_MAP[i];
        if (info.pool_id != -1)
        {
            P_MediaFrameVersionCtrlPool_T pool(new MediaFrameVersionCtrlPool(all_obj_factory_[info.factory_id].get(),info.init_num,info.inc_num,info.pool_id));
            if (pool->Open())
            {
                all_obj_pool_.push_back(pool);
            }
            else
            {
                MEDIA_LOG_ERROR("MediaFrameFactoty::InitObjPool:init pool fail,id ="<<info.pool_id);
                return false;
            }
        }
    }

    return true;
}

//这里是顺序查找，可改为折半查找，进一步提高效率
inline const PoolMagicInfo& GetPoolInfo(int size)
{
    int i = 0;
    for (i = 0; i<POOL_END_INDEX-1; ++i)
    {
        if (size >= OBJECT_POOL_MAGIC_MAP[i].size_start && size < OBJECT_POOL_MAGIC_MAP[i+1].size_start)
        {
            break;
        }
    }

    return OBJECT_POOL_MAGIC_MAP[i];
}

MediaFrame* ubp::media::MediaFramePoolFactoryImp::BorrowObject(int size)
{
    if (!active_)
    {
        return NULL;
    }

    const PoolMagicInfo& info = GetPoolInfo(size);
    if (info.pool_id == -1)
    {
        //16字节对齐
        if ((size & 0x000F) != 0)
        {
            size = (size | 0x000F) + 1;  //不是16的倍数凑成16的倍数
        }
        
        return new MediaFrame(size);
    }
    else
    {
        return all_obj_pool_[info.pool_id]->BorrowObject();
    }
        
    return NULL;
}

void ubp::media::MediaFramePoolFactoryImp::ReturnObject( MediaFrame* frame)
{
    if (!active_)
    {
        return;
    }

    if (!frame->IsFromPool())
    {
        delete frame;
    }
    else
    {
        int poolid = frame->PoolId();
        UBP_ASSERT( static_cast<unsigned int>(poolid) <= all_obj_pool_.size());
        if (all_obj_pool_.size() > static_cast<unsigned int>(poolid))
        {
            all_obj_pool_[poolid]->ReturnObject(frame);
        }
    }
}

ubp::media::MediaFramePoolFactoryImp::MediaFramePoolFactoryImp()
    :active_(false),monitor_task_(NULL)
{
}

ubp::media::MediaFramePoolFactoryImp::~MediaFramePoolFactoryImp()
{
    Fini();
}

void ubp::media::MediaFramePoolFactoryImp::Check()
{
    if (!active_)
    {
        return;
    }
    
    std::for_each(std::begin(all_obj_pool_),std::end(all_obj_pool_),[](P_MediaFrameVersionCtrlPool_T pool)
    {
        UBP_ASSERT(pool);
        pool->Check();
    }
    );
}

ubp::media::MediaFrameFactory::MediaFrameFactory()
    :imp_(NULL),active_(false)
{
}

ubp::media::MediaFrameFactory::~MediaFrameFactory()
{
    try
    {
        Fini();
        if (imp_)
        {
            delete imp_;
        }
    }
    catch(...)
    {
    }
}

bool ubp::media::MediaFrameFactory::Init()
{
    bool res = false;
    if (imp_)
    {
        res = imp_->Init();
    }
    
    active_ = res;
    return active_;
}

void ubp::media::MediaFrameFactory::Fini()
{
    if (active_ && imp_)
    {
        imp_->Fini();
    }

    active_ = false;
}

MediaFrame* ubp::media::MediaFrameFactory::BorrowObject( int size )
{
    if (active_)
    {
        return imp_->BorrowObject(size);
    }
    
    return NULL;
}

MediaFrame* ubp::media::MediaFrameFactory::CloneObject( MediaFrame* obj )
{    
    if (active_ && obj)
    {
         MediaFrame* clone_obj = imp_->BorrowObject(obj->len);
         if (clone_obj != NULL)
         {
             *clone_obj = *obj;
             return clone_obj;
         }
    }

    return NULL;
}

void ubp::media::MediaFrameFactory::ReturnObject( MediaFrame* obj)
{
    if (active_)
    {
        imp_->ReturnObject(obj);
    }
}

MediaFrameFactory& ubp::media::MediaFrameFactory::Instance()
{
    static MediaFrameFactory instance;
    return instance;
}

ubp::media::P_MediaFrameWrapper_T ubp::media::MediaFrameFactory::CreateFrame( int size )
{
    P_MediaFrameWrapper_T frame;
    MediaFrame* tmp_frame = Instance().BorrowObject(size);
    if (tmp_frame)
    {
        frame.reset(new MediaFrameWrapper(tmp_frame));
    }
    return frame;
}

ubp::media::P_MediaFrameWrapper_T ubp::media::MediaFrameFactory::CloneFrame( P_MediaFrameWrapper_T frame )
{
     P_MediaFrameWrapper_T clone_frame;
    if (frame == NULL)
    {
        return clone_frame;
    }
 
    MediaFrame* tmp_frame = Instance().CloneObject(frame->GetMediaFrame());
    if (tmp_frame)
    {
        clone_frame.reset(new MediaFrameWrapper(tmp_frame));
    }

    return clone_frame;
}

void ubp::media::MediaFrameFactory::Check()
{
    if (active_)
    {
        imp_->Check();
    }
}

bool ubp::media::MediaFrameCommonFactoryImp::Init()
{
    return true;
}

void ubp::media::MediaFrameCommonFactoryImp::Fini()
{
}

MediaFrame* ubp::media::MediaFrameCommonFactoryImp::BorrowObject( int size )
{
    return new MediaFrame(size);
}

void ubp::media::MediaFrameCommonFactoryImp::ReturnObject( MediaFrame* obj)
{
    if (obj)
    {
        delete obj;
    }
}

void ubp::media::MediaFrameCommonFactoryImp::Check()
{
}

ubp::media::MediaFrameCommonFactoryImp::MediaFrameCommonFactoryImp()
{

}

ubp::media::MediaFrameCommonFactoryImp::~MediaFrameCommonFactoryImp()
{

}



ubp::media::MediaFrameFactoryImpItf::~MediaFrameFactoryImpItf()
{
}

ubp::media::MediaFrameWrapper::MediaFrameWrapper(MediaFrame* frame )
    :frame_(frame)
{
}

ubp::media::MediaFrameWrapper::~MediaFrameWrapper()
{
    try
    {
        if (frame_ != NULL)
        {
            MediaFrameFactory::Instance().ReturnObject(frame_);
        }
    }
    catch (...)
    {
    }    
}


ubp::media::PoolMonitorTask::PoolMonitorTask( MediaFramePoolFactoryImp& pool )
    :stop_(false),pool_(pool)
{

}


void ubp::media::PoolMonitorTask::Stop()
{
    stop_ = true;
}

ACE_INT32 ubp::media::PoolMonitorTask::call( void )
{
    MEDIA_LOG_INFO("PoolMonitorTask::start now.");
    while(!stop_)
    {
        ACE_OS::sleep(1);
        pool_.Check();
    }
    MEDIA_LOG_INFO("PoolMonitorTask::stop now.");
    return 0;
}
