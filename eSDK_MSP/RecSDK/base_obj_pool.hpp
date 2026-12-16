#ifndef UBP_BASE_OBJ_POOL_HPP_
#define UBP_BASE_OBJ_POOL_HPP_

#include <list>

#include "obj_pool_itf.hpp"
#include "boost/foreach.hpp"
#include "ace/Synch_Traits.h"
#include "ace/Guard_T.h"
#include "ace/Recursive_Thread_Mutex.h"
#include "ace/Null_Mutex.h"
#include "ubp_assert.hpp"

namespace ubp
{
namespace object_pool
{

template<typename T,typename ACELOCK>
class BaseObjectPool
    :public ObjPoolItf<T>
{
public:
    BaseObjectPool(PoolableObjFactoryItf<T>* factory,unsigned int init_num,unsigned int increasement,unsigned int max_num = 10000);
    virtual ~BaseObjectPool();
    virtual T* BorrowObject();
    virtual void ReturnObject( T* );

    virtual bool OnOpen();

    virtual void OnClose();
 protected:
    virtual void AddObject();

    virtual bool ValidObject( T * obj) 
    {
        if (NULL == obj_factory_)
        {
            return false;
        }
        
        return obj_factory_->ValidObject(obj);
    }
    
    ACELOCK mutex_;
    std::list<T*> obj_list_;

    unsigned int init_obj_num_;
    unsigned int cur_obj_num_;
    unsigned int total_obj_num_;
    unsigned int max_obj_num_;
    unsigned int inc_obj_num_;
};

template<typename T,typename ACELOCK>
BaseObjectPool<T,ACELOCK>::BaseObjectPool(PoolableObjFactoryItf<T>* factory,unsigned int init_num,unsigned int increasement,unsigned int max_num)
    :ObjPoolItf<T>(factory),init_obj_num_(init_num),max_obj_num_(max_num),cur_obj_num_(0),inc_obj_num_(increasement),total_obj_num_(0)
{
    if (init_obj_num_ > max_obj_num_ && max_obj_num_ > 0)
    {
        init_obj_num_ = max_obj_num_ / 2 + 1;
    }    
}

template<typename T,typename ACELOCK>
BaseObjectPool<T,ACELOCK>::~BaseObjectPool()
{
    try
    {
        Close();
    }
    catch (...)
    {
    }
}

template<typename T,typename ACELOCK>
void BaseObjectPool<T,ACELOCK>::OnClose()
{
    if(is_close_)
    {
        return;
    }

    //清除现有的对象，已经使用的对象不管
    ACE_GUARD(ACELOCK,mon,mutex_);
    std::list<T*>::iterator iter = obj_list_.begin();
    while(iter != obj_list_.end())
    {
        obj_factory_->DestoryObj(*iter);
        iter = obj_list_.erase(iter);
    }
    
    is_close_ = true;
}

template<typename T,typename ACELOCK>
bool BaseObjectPool<T,ACELOCK>::OnOpen()
{
    if (IsOpen())
    {
        return true;
    }

    for (unsigned int i = 0;i< init_obj_num_;++i)
    {
        T* obj = obj_factory_->MakeObj();   
        if (obj == NULL)
        {
            continue;
        }
        
        obj_list_.push_back(obj);
        ++cur_obj_num_;
        ++total_obj_num_;
    }

    return (cur_obj_num_ > 0);
}

template<typename T,typename ACELOCK>
void BaseObjectPool<T,ACELOCK>::AddObject()
{
    if (max_obj_num_ !=0 && total_obj_num_ >= total_obj_num_)
    {
        return;
    }

    ACE_GUARD(ACELOCK,mon,mutex_);
    for (unsigned int i = 0;i< inc_obj_num_; ++i)
    {
        T* obj = obj_factory_->MakeObj();
        if (obj == NULL)
        {
            continue;
        }

        obj_list_.push_back(obj);
        ++cur_obj_num_;
        ++total_obj_num_;

        if (max_obj_num_ !=0 && total_obj_num_ >= total_obj_num_)
        {
            break;
        }
    }
}

template<typename T,typename ACELOCK>
T* BaseObjectPool<T,ACELOCK>::BorrowObject()
{
    ACE_GUARD_RETURN(ACELOCK,mon,mutex_,NULL);
    if (obj_list_.empty())
    {
        AddObject();
    }

    if (obj_list_.empty())
    {
        return NULL;
    }

    T* obj = obj_list_.front();
    obj_list_.pop_front();
    --cur_obj_num_;

    return obj;
}

template<typename T,typename ACELOCK>
void BaseObjectPool<T,ACELOCK>::ReturnObject( T* obj)
{
    if (IsClose())
    {
        obj_factory_->DestoryObj(obj);
        return;
    }
    
    if (obj_factory_->ValidObj(obj))
    {
        ACE_GUARD(ACELOCK,mon,mutex_);
        obj_list_.push_back(obj);
        ++cur_obj_num_;
    }
    else
    {
        //非法对象，不是我创建的，正常情况下走不到
        UBP_ASSERT(!"ReturnObject:object not from pool.");
    }
}

}
}

#endif