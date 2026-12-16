/********************************************************************
Copyright 2012,TD-Tech. Co., Ltd.
Filename:      service_base_itf.hpp
Author:      ZhongWei
Created:       2012/10/30 10:28
Description:
*********************************************************************/

#ifndef  PLATFORM_MODULES_SCA_SERVICEBASEITF_HPP_
#define  PLATFORM_MODULES_SCA_SERVICEBASEITF_HPP_

#include "ace/Basic_Types.h"

#ifdef WIN32
#define SERVICE_EXPORT __declspec(dllexport)
#else
#define SERVICE_EXPORT
#endif

namespace ubp
{
namespace platform
{
namespace sca
{

class ServiceBaseItf
{
  public:
    virtual ACE_INT32 Init(void) = 0;     //called when service start
    virtual ACE_INT32 Fini(void) = 0;     //called before service terminated


    virtual ACE_INT32 ReloadEnv(void)   //called when xxx_agent.xml  reload,no use now
    {
      return 0;
    };

    //called when a service running state change
    virtual ACE_INT32 ProcSvcStateChange(const char *svc_key, const bool running)
    {
      return 0;
    };

    virtual ~ServiceBaseItf()
    {

    }
  private:
    void *parent_;
};
typedef ServiceBaseItf *(*DLLFUNC)();

//Service dll must implement as below
/*
extern "C" PLATFORM_IMPORT_EXPORT
ServiceBaseItf* CreateUBPService(void)
{
    return new ServiceImpl();
}
*/
}
}
}
#endif //PLATFORM_MODULES_SCA_SERVICEBASEITF_HPP_

