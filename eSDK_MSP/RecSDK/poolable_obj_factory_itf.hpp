#ifndef UBP_POOLABLE_OBJ_FACTORY_HPP_
#define UBP_POOLABLE_OBJ_FACTORY_HPP_

namespace ubp
{
namespace object_pool
{

template<typename T>
class PoolableObjFactoryItf
{
  public:
    virtual ~PoolableObjFactoryItf()
    {
    }
    virtual T *MakeObj() = 0;
    virtual bool ValidObj(T *) = 0;
    virtual void DestoryObj(T *) = 0;
};

template<typename T,typename K>
class KeyPoolableObjFactoryItf
{
public:
    virtual ~KeyPoolableObjFactoryItf()
    {
    }
    virtual T *MakeObj(const K& key) = 0;
    virtual bool ValidObj(T *) = 0;
    virtual void DestoryObj(T *) = 0;
};

}
}

#endif