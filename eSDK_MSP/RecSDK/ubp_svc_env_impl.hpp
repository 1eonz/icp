/********************************************************************
Copyright 2012,TD-Tech. Co., Ltd.
Filename:      ubp_svc_env_impl.hpp
Author:      ZhongWei
Created:       2012/10/30 10:28
Description:
*********************************************************************/

#ifndef  PLATFORM_MODULES_SCA_UBP_SVC_ENV_IMPL_HPP_
#define  PLATFORM_MODULES_SCA_UBP_SVC_ENV_IMPL_HPP_

#include <string>
#include <map>
#include "ace/Null_Mutex.h"
#include "ace/Singleton.h"
#include "platform/modules/sca/ubp_svc_env.hpp"
#include "platform/modules/frame/module_base.hpp"
#include "platform/modules/frame/module_context.hpp"
#include "platform/modules/util/no_copy.hpp"

using namespace ubp::platform::frame;

namespace ubp
{
namespace platform
{
namespace sca
{

//服务环境参数类，单实例对像，通过该对象可以取得当前进程相关的环境数据
class  ServiceEnvImpl:
  public ubp::platform::frame::ModuleBase<ServiceEnv>,
  private ubp::platform::util::NonCopyable
{
    friend class ACE_Singleton<ServiceEnvImpl, ACE_Null_Mutex>;

  public:
    ACE_INT32 Init(void);
    ACE_INT32 Fini(void);
    ACE_INT32 Init(const std::string service_name, const std::string service_type);
    std::string ServiceName(void);
    std::string ServiceType(void);
    void AttachProxy(ProcessProxy *proxy);
    ProcessProxy *GetProcProxy(void);
	virtual ACE_INT32 LoadCommonModules( void );
  private:
    ServiceEnvImpl(void);
    ~ServiceEnvImpl(void);

  private:
    std::string service_name_;
    std::string service_type_;
    ModuleContext *module_context_;
    ProcessProxy *proc_proxy_;
    bool db_mode_;
};


typedef ACE_Unmanaged_Singleton<ServiceEnvImpl, ACE_Null_Mutex> ServiceEnvImpl_T;
SCA_IMPORT_EXPORT_SINGLETON_DECLARE(
  ACE_Unmanaged_Singleton, ServiceEnvImpl, ACE_Null_Mutex)

}
}
}
#endif //PLATFORM_MODULES_SCA_UBP_SVC_ENV_IMPL_HPP_

