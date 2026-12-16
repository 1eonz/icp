#ifndef UBP_OBJ_POOL_ITF_HPP_
#define UBP_OBJ_POOL_ITF_HPP_

#include "poolable_obj_factory_itf.hpp"
#include <memory>

namespace ubp
{
namespace object_pool
{

template<typename T>
class ObjPoolItf
{
  public:
    explicit ObjPoolItf(PoolableObjFactoryItf<T> *factory);
    virtual ~ObjPoolItf();
    bool Open();
    void Close();
    bool IsOpen() const
    {
      return is_open_;
    }
    bool IsClose() const
    {
      return is_close_;
    }

    virtual T *BorrowObject() = 0;
    virtual void ReturnObject(T *) = 0;
    virtual bool ValidObject(T *) = 0; //该对象是不是来自于此池
  protected:
    virtual bool OnOpen() = 0;
    virtual void OnClose() = 0;

    PoolableObjFactoryItf<T> *obj_factory_;

    bool is_close_;
    bool is_open_;
};

template<typename T>
bool ObjPoolItf<T>::Open()
{
  if(is_open_)
     return true;
  is_open_ = OnOpen();
  return is_open_;
}

template<typename T>
void ObjPoolItf<T>::Close()
{
   if(is_close_)
     return;
   OnClose();
   is_close_ = true;
}

template<typename T>
ObjPoolItf<T>::ObjPoolItf(PoolableObjFactoryItf<T> *factory)
  : obj_factory_(factory), is_close_(false), is_open_(false)
{
}

template<typename T>
ObjPoolItf<T>::~ObjPoolItf()
{
}

}
}


#endif