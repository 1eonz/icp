#ifndef UBP_BASE_POOLABLE_OBJ_FACTORY_HPP_
#define UBP_BASE_POOLABLE_OBJ_FACTORY_HPP_

namespace ubp
{
namespace object_pool
{

template<typename T>
class BasePoolableObjFactory
  : public PoolableObjFactoryItf<T>
{
    T *MakeObj();
    bool ValidObj(T *);
    void DestoryObj(T *);
};

template<typename T>
T *BasePoolableObjFactory<T>::MakeObj()
{
  return new T();
}

template<typename T>
bool BasePoolableObjFactory<T>::ValidObj(T *obj)
{
  return true;
}

template<typename T>
void BasePoolableObjFactory<T>::DestoryObj(T *obj)
{
  delete obj;
}

}
}


#endif