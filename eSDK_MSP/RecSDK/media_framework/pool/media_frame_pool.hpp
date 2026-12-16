#ifndef UBP_MEDIA_FRAME_POOL_HPP_
#define UBP_MEDIA_FRAME_POOL_HPP_

#include <list>
#include <map>
#include <vector>
#include "ace/Recursive_Thread_Mutex.h"

#include "obj_pool_itf.hpp"
#include "poolable_obj_factory_itf.hpp"
#include "ubp_threadpool.hpp"

#include "media_framework/framework/media_frame.hpp"
#include "boost/shared_ptr.hpp"


namespace ubp
{
namespace media
{
class MediaFrame;

template<int _Size>
class PoolableMediaFrameFactory
    : public ubp::object_pool::PoolableObjFactoryItf<MediaFrame>
{
    public:
        PoolableMediaFrameFactory(int factory_id)
            : factory_id_(factory_id)
        {
        }

        MediaFrame *MakeObj()
        {
            MediaFrame *obj = new MediaFrame(_FRAME_SIZE);
            obj->FactoryId(factory_id_);
            return obj;
        }

        void DestoryObj(MediaFrame *frame)
        {
            if(ValidObj(frame))
            {
                delete frame;
            }
        }
    private:
        bool ValidObj(MediaFrame *frame)
        {
            if(frame != NULL)
            {
                return (frame->FactoryId() == factory_id_);
            }
            return false;
        }

        enum {_FRAME_SIZE = _Size};
        int factory_id_;
};

class MediaFramePoolFactoryImp;
class MediaFrameVersionCtrlPool
    : public ubp::object_pool::ObjPoolItf<MediaFrame>
{
    public:
        MediaFrameVersionCtrlPool(ubp::object_pool::PoolableObjFactoryItf<MediaFrame> *factory, unsigned int init_num, unsigned int increasement, int poolid);
        ~MediaFrameVersionCtrlPool();

        MediaFrame *BorrowObject();
        void ReturnObject(MediaFrame *obj);

    private:
        bool ValidObject(MediaFrame *);
        void AddObject();
        void ReleaseObject();

        virtual bool OnOpen();
        virtual void OnClose();

        std::string debug_str_;

        unsigned int init_num_;
        unsigned int inc_num_;
        int pool_id_;
        int cur_ver_;
        int max_ver_;

        void Check();
        std::string ToString();
        int check_round_;

        friend class MediaFramePoolFactoryImp;
        ACE_Recursive_Thread_Mutex mutex_;
        typedef  std::list<MediaFrame *> MEDIA_FRAME_LIST;
        typedef  boost::shared_ptr<MEDIA_FRAME_LIST> P_MEDIA_FRAME_LIST;
        std::map<int, P_MEDIA_FRAME_LIST> ver_obj_container_;
};

typedef ubp::object_pool::PoolableObjFactoryItf<MediaFrame> BaseMediaFramePoolableObjFactory;
typedef boost::shared_ptr<BaseMediaFramePoolableObjFactory> P_BaseMediaFramePoolableObjFactory_T;
typedef boost::shared_ptr<MediaFrameVersionCtrlPool> P_MediaFrameVersionCtrlPool_T;


class MediaFrameFactoryImpItf
{
public:
    virtual bool Init() =0;
    virtual void Fini() =0;
    virtual void Check() =0;
    virtual MediaFrame* BorrowObject(int size) = 0; 
    virtual void ReturnObject(MediaFrame*) = 0; 
    virtual ~MediaFrameFactoryImpItf();
};

class MediaFrameWrapper
{
  public:
    explicit MediaFrameWrapper(MediaFrame *frame);
    virtual ~MediaFrameWrapper();

    MediaFrame *GetMediaFrame()
    {
      return frame_;
    }
  protected:
    MediaFrame *frame_;
};

typedef boost::shared_ptr<MediaFrameWrapper> P_MediaFrameWrapper_T;



class MediaFrameFactory
{
public:
    virtual ~MediaFrameFactory();

    static P_MediaFrameWrapper_T CreateFrame(int size);
    static P_MediaFrameWrapper_T CloneFrame(P_MediaFrameWrapper_T frame);
	
    static MediaFrameFactory& Instance();
    bool Init();
    void Fini();
    void Check();
    
    void SetFactoryImp(MediaFrameFactoryImpItf* imp)
    {
        imp_ = imp;
    }

    //todo:这三个函数后面移动为私有的
	MediaFrame* BorrowObject(int size); 
    MediaFrame* CloneObject(MediaFrame* obj); 
    void ReturnObject(MediaFrame*); 
private:	
    friend class MediaFrameWrapper;
    MediaFrameFactory();

    MediaFrameFactoryImpItf* imp_;
    bool active_;
};

class MediaFramePoolFactoryImp;
class PoolMonitorTask
    :public ubp::platform::thread::WorkerRequest
{
public:
    PoolMonitorTask(MediaFramePoolFactoryImp& pool);
    void Stop();
private:
    virtual ACE_INT32 call( void );
    bool stop_;

    MediaFramePoolFactoryImp& pool_;
};

class MediaFramePoolFactoryImp
    :public MediaFrameFactoryImpItf
{
public:
    MediaFramePoolFactoryImp();
    ~MediaFramePoolFactoryImp();
   
    bool Init();
    void Fini();

    MediaFrame* BorrowObject(int size); 
    void ReturnObject(MediaFrame*); 
    virtual void Check();
private:
    bool InitObjFactoty();
    bool InitObjPool();

    std::vector<P_BaseMediaFramePoolableObjFactory_T> all_obj_factory_;
    std::vector<P_MediaFrameVersionCtrlPool_T> all_obj_pool_;
    bool active_;
    PoolMonitorTask* monitor_task_;
};

class MediaFrameCommonFactoryImp
    :public MediaFrameFactoryImpItf
{
 public:
     MediaFrameCommonFactoryImp();
     ~MediaFrameCommonFactoryImp();
    virtual bool Init();
    virtual void Fini();
    virtual void Check();
    virtual MediaFrame* BorrowObject( int size );

    virtual void ReturnObject( MediaFrame* );
};

}
}

#endif
