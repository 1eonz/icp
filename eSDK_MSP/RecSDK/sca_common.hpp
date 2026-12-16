/********************************************************************
Copyright 2012,TD-Tech. Co., Ltd.
Filename:      sca_common.hpp
Author:      ZhongWei
Created:       2012/07/23 10:28
Description:
*********************************************************************/
#ifndef  PLATFORM_MODULES_SCA_SCA_COMMON_HPP_
#define  PLATFORM_MODULES_SCA_SCA_COMMON_HPP_

#include <map>
#include "platform/modules/trace/ubp_trace.hpp"
#include "platform/modules/error/ubp_error.hpp"
#include "platform/modules/mq/mq_context_itf.hpp"
#include "platform/sca_msg.pb.h"
#include "platform/modules/util/utils.hpp"

#ifndef WIN32
#pragma GCC system_header  //屏蔽告警："-Wunused-variable"
#endif

#define UBP_SCA_FUNC_TRACE(OBJ) UBP_FUNC_TRACE("PLATFORM.SCA",OBJ)
#define UBP_SCA_FUNC_INFO(OBJ) UBP_FUNC_INFO("PLATFORM.SCA",OBJ)
#define UBP_SCA_DEBUG(LOG) UBP_LOGGER_DEBUG("PLATFORM.SCA", LOG)
#define UBP_SCA_INFO(LOG) UBP_LOGGER_INFO("PLATFORM.SCA", LOG)
#define UBP_SCA_WARN(LOG)  UBP_LOGGER_WARN("PLATFORM.SCA", LOG)
#define UBP_SCA_ERROR(LOG)  UBP_LOGGER_ERROR("PLATFORM.SCA", LOG)
#define UBP_SCA_FATAL(LOG)  UBP_LOGGER_FATAL("PLATFORM.SCA", LOG)

#define UBP_HOTFIX_FUNC_TRACE(OBJ) UBP_FUNC_TRACE("PLATFORM.hotfix",OBJ)
#define UBP_HOTFIX_DEBUG(LOG) UBP_LOGGER_DEBUG("PLATFORM.hotfix", LOG)
#define UBP_HOTFIX_INFO(LOG) UBP_LOGGER_INFO("PLATFORM.hotfix", LOG)
#define UBP_HOTFIX_ERROR(LOG)  UBP_LOGGER_ERROR("PLATFORM.hotfix", LOG)
#define UBP_HOTFIX_WARN(LOG)  UBP_LOGGER_WARN("PLATFORM.hotfix", LOG)
#define UBP_HOTFIX_FATAL(LOG)  UBP_LOGGER_FATAL("PLATFORM.hotfix", LOG)
#define SVC_BENCHMARK_LOGGER "UBP.BENCHMARK.SVC"
#define SVC_BENCHMARK_FUNC_TRACE(OBJ) UBP_FUNC_TRACE(SVC_BENCHMARK_LOGGER,OBJ)
#define SVC_BENCHMARK_FUNC_INFO(OBJ) UBP_FUNC_INFO(SVC_BENCHMARK_LOGGER,OBJ)
#define SVC_BENCHMARK_DEBUG(LOG) UBP_LOGGER_DEBUG(SVC_BENCHMARK_LOGGER, LOG)
#define SVC_BENCHMARK_INFO(LOG) UBP_LOGGER_INFO(SVC_BENCHMARK_LOGGER, LOG)
#define SVC_BENCHMARK_WARN(LOG)  UBP_LOGGER_WARN(SVC_BENCHMARK_LOGGER, LOG)
#define SVC_BENCHMARK_ERROR(LOG)  UBP_LOGGER_ERROR(SVC_BENCHMARK_LOGGER, LOG)
#define SVC_BENCHMARK_FATAL(LOG)  UBP_LOGGER_FATAL(SVC_BENCHMARK_LOGGER, LOG)


#define SCA_CHECK_CONDITION_RETURN(CONDITION,ERRMSG) \
  CHECK_CONDITION_RETURN(UBP_SCA_ERROR,CONDITION,ERRMSG)

#define SCA_CHECK_CONDITION_RETURN_FAIL(CONDITION,ERRMSG) \
  CHECK_CONDITION_RETURN_FAIL(UBP_SCA_ERROR,CONDITION,ERRMSG)

#define SCA_CHECK_CONDITION_RETURN_ERRCODE(CONDITION,ERROR_CODE) \
  CHECK_CONDITION_RETURN_ERRCODE(UBP_SCA_ERROR,CONDITION,ERROR_CODE)

#define SCA_CHECK_CONDITION_RETURN_NULL(CONDITION,ERRMSG) \
  CHECK_CONDITION_RETURN_NULL(UBP_SCA_ERROR,CONDITION,ERRMSG)

#define SCA_CHECK_VAL_RETURN(CHECK_VAL,ERRMSG) \
  CHECK_VAL_RETURN(UBP_SCA_ERROR,CHECK_VAL,ERRMSG)

#define SCA_CHECK_VAL_RETURN_FAIL(CHECK_VAL,ERRMSG)\
  CHECK_VAL_RETURN_FAIL(UBP_SCA_ERROR,CHECK_VAL,ERRMSG)

#define SCA_CHECK_VAL_RETURN_NULL(CHECK_VAL,ERRMSG) \
  CHECK_VAL_RETURN_NULL(UBP_SCA_ERROR,CHECK_VAL,ERRMSG)

#define SCA_CHECK_VAL_RETURN_ERRCODE(CHECK_VAL,ERRMSG) \
  CHECK_VAL_RETURN_ERRCODE(UBP_SCA_ERROR,CHECK_VAL,ERRMSG)

#define SCA_CHECK_NULL_RETURN(PTR,ERRMSG) \
  CHECK_NULL_RETURN(UBP_SCA_ERROR,PTR,ERRMSG)

#define SCA_CHECK_NULL_RETURN_FAIL(PTR,ERRMSG) \
  CHECK_NULL_RETURN_FAIL(UBP_SCA_ERROR,PTR,ERRMSG)

#define SCA_CHECK_NULL_RETURN_NULL(PTR,ERRMSG) \
  CHECK_NULL_RETURN_NULL(UBP_SCA_ERROR,PTR,ERRMSG)

#define SCA_CHECK_NULL_RETURN_ERRCODE(PTR,ERROR_CODE) \
  CHECK_NULL_RETURN_ERRCODE(UBP_SCA_ERROR,PTR,ERROR_CODE)

//TODO:删除，用util的公共方法
#define SCA_ENV_PATH ubp::platform::util::Utils::GetUBPRootPath() //std::string(ACE_OS::getenv("EASY_INSTALL"))
#define SCA_PID_FILE_PATH SCA_ENV_PATH + "//var//tmp//"
#define SCA_PID_FILE(A) SCA_PID_FILE_PATH + A + ".pid"

#define SCA_CONF_PATH SCA_ENV_PATH + "//conf//"
#define SCA_COMMON_MODULE_DEFINE_FILE SCA_CONF_PATH+"ubp_frm_moduledef.xml"

#define UBP_SCA_DAEM_NAME "ubp_daem"
#define UBP_SCA_DAEM_TYPE "daem_agent"
#define UBP_SCA_ADM_NAME "ubp_adm"
#define UBP_SCA_ADM_TYPE "adm_agent"

//TODO:删除，用公共错误码
#define UBP_SCA_SUCCESS UBP_SUCCESS
#define UBP_SCA_FAIL    UBP_FAIL

//检查值是否成功，如果有错则打印错误并返回错误
#define UBP_SCA_RETURN_IF_FAIL(CHECK_VAL,ERROR_DETAIL) \
  do { if( UBP_SCA_SUCCESS != CHECK_VAL) { \
      UBP_SCA_ERROR(ERROR_DETAIL); \
      return UBP_SCA_FAIL; }  \
  } while (0)
//检查值是否成功，如果有错则打印错误
#define UBP_SCA_CALL_IF_FAIL(CHECK_VAL,ERROR_DETAIL) \
  do { if( UBP_SCA_SUCCESS != CHECK_VAL) { \
      UBP_SCA_ERROR(ERROR_DETAIL); }  \
  } while (0)

#define UBP_SCA_RETURN_IF_NULL(CHECK_VAL,ERROR_CODE,ERROR_DETAIL) \
  do { if( NULL == CHECK_VAL) { \
      UBP_SCA_ERROR(ERROR_DETAIL); \
      return ERROR_CODE; }  \
  } while (0)

//检查值是否正确，如果不正确则打印错误并返回
#define UBP_SCA_RETURN_IF_ERROR(CHECK_CONDITION,ERROR_CODE,ERROR_DETAIL) \
  do { if(!(CHECK_CONDITION)) { \
      UBP_SCA_ERROR(ERROR_DETAIL); \
      return ERROR_CODE; }  \
  } while (0)

//释放指针对象
#define UBP_SCA_RELEASE_OBJ(OBJ_POINTER) \
  do { if(OBJ_POINTER != NULL) { \
      delete OBJ_POINTER; \
      OBJ_POINTER = NULL;}  \
  } while (0)

//检查空指针并打印
#define CHECK_PTR_RETURN(p, ret) \
  do \
  { \
    if (p==NULL) \
    { \
      std::string aaa=#p; \
      std::string bbb=#ret; \
      UBP_SCA_ERROR("ERROR ,NULL PTR:"<<aaa<<", ret:"<<bbb); \
      return ret; \
    } \
  }while(0);

static const char *UBP_SCA_MESSAGE_ID = "ubp.platform.sca.ScaMessage";
//static const char *UBP_SCA_SERVICE_MESSAGE_ID = "ubp.platform.sca.ScaServiceMessage";
static const char *UBP_SCA_SVC_MESSAGE_ID =             "ubp.platform.sca.ScaSvcMessage";
static const char *UBP_SCA_SVCRUNINFO_LIST_MESSAGE_ID =  "ubp.platform.sca.ScaMsgServiceRunInfoList";
static const char *UBP_SCA_SVCSTATE_LIST_MESSAGE_ID =  "ubp.platform.sca.ScaMsgSvcStateList";
static const char *UBP_NETWOKINFO_LIST_MESSAGE_ID =       "ubp.platform.sca.NetWorkInfoList"; //added by xiaolg
static const char *UBP_NETWOK_RSP_MESSAGE_ID  =          "ubp.platform.sca.NetWorkInfoListRsp";//added by xiaolg
static const char *UBP_NETWOK_MESSAGE_ID   =             "ubp.platform.sca.NetWorkMessage";
static const char *UBP_SCA_ACCNT_INFO_MESSAGE_ID =       "ubp.platform.sca.DbAccntMessage";
static const char *UBP_LGNINFO_CHG_MESSAGE_ID =       "ubp.platform.ReqLogin";
static const char *UBP_SCA_PROC_STARTTIME_MSGID =       "ubp.platform.sca.ProcessStartTime";
static const char *UBP_SCA_PROC_STOPTIME_MSGID =       "ubp.platform.sca.ProcessStopTime";

//added for process state message
static const char *UBP_SCA_PROCESS_STATE_MESSAGE_ID = "ubp.platform.sca.ProcessStateMessage";

//定义SCA消息类型
//服务状态查询
static const char *SCA_MSG_REQ_QUERY_STATE  =   "REQ_QUERY_STATE";
static const char *SCA_MSG_RSP_QUERY_STATE  =   "RSP_QUERY_STATE";
static const char *SCA_MSG_REQ_QUERY_ALL   =    "REQ_QUERY_ALL"  ;     //查询所有服务的状态
static const char *SCA_MSG_REQ_RUN_SH_SC  =     "REQ_RUN_SHELL_SCRIPTS";  //状态变化异步消息
static const char *SCA_MSG_PUB_UPDATE_STATE =   "PUB_UPDATE_STATE";  //广播状态变化
static const char *SCA_MSG_DEAL_UPDATE_STATE =  "DEAL_UPDATE_STATE";  //状态变化异步消息
static const char *SCA_MSG_REQ_QUERY_NETWORK =   "REQ_QUERY_NETWORK" ; //added by xiaolg
static const char *SCA_MSG_PUB_SVC_STATE =   "PUB_SVC_STATE" ; //added by yuanyingchao

// dump 内存报告
static const char *SCA_MSG_REQ_PROF_MEMINFO  =   "REQ_PROF_MEMINFO";
static const char *SCA_MSG_REQ_STOP_PROF  =   "REQ_STOP_PROF";

//服务控制命令
static const char *SCA_MSG_REQ_STOPALL_SVC =      "REQ_STOP_ALL_SVC";
static const char *SCA_MSG_REQ_RESTART_SVC =      "REQ_RESTART_SVC";
static const char *SCA_MSG_REQ_START_SVC =      "REQ_START_SVC";
static const char *SCA_MSG_RSP_START_SVC =      "RSP_START_SVC";
static const char *SCA_MSG_REQ_RESTART_SINGLE_SVC =      "REQ_RESTART_SINGLE_SVC";
static const char *SCA_MSG_RSP_RESTART_SINGLE_SVC =      "RSP_RESTART_SINGLE_SVC";
static const char *SCA_MSG_REQ_STOP_SVC =       "REQ_STOP_SVC";
static const char *SCA_MSG_RSP_STOP_SVC =       "RSP_STOP_SVC";
static const char *SCA_MSG_REQ_KILL_SVC =       "REQ_KILL_SVC";
static const char *SCA_MSG_RSP_KILL_SVC  =      "RSP_KILL_SVC";
//#define SCA_MSG_REQ_RELOAD          "REQ_RELOAD"
//#define SCA_MSG_RSP_RELOAD          "RSP_RELOAD"
static const char *SCA_MSG_REQ_TERM_SVC  =      "REQ_TERM_SVC" ;   //发送给要停止的进程，让其停止
static const char *SCA_MSG_RSP_TERM_SVC  =      "RSP_TERM_SVC";
static const char *SCA_MSG_REQ_HEARTBEAT  =      "REQ_HEARTBEAT" ;

//定义服务信息相关通知
static const char *SCA_MSG_REQ_REG_SVCS  =      "REQ_REG_SVCS" ;     //将svcinfo注册到主机的请求
static const char *SCA_MSG_RSP_REG_SVCS =       "RSP_REG_SVCS";      //将svcinfo注册到主机的响应
static const char *SCA_MSG_REQ_GET_SVCS  =      "REQ_GET_SVCS" ;     //向daem请求获取所有的svcinfo请求
static const char *SCA_MSG_RSP_GET_SVCS  =      "RSP_GET_SVCS" ;     //向daem请求获取所有的svcinfo响应
static const char *SCA_MSG_REQ_SYNC_SVCS  =      "REQ_SYNC_SVCS";      //向主机发出同步svcinfo的请求
static const char *SCA_MSG_RSP_SYNC_SVCS  =      "RSP_SYNC_SVCS" ;     //向主机发出同步svcinfo的响应
static const char *SCA_MSG_PUB_RLD_SVC  =       "PUB_SVC_RLD";       //MSG: 更新ServiceInfo
static const char *SCA_MSG_REQ_GET_LOCSVCS  =      "REQ_GET_LOCSVCS" ;     //向daem请求获取本系统服务请求
static const char *SCA_MSG_RSP_GET_LOCSVCS  =      "RSP_GET_LOCSVCS" ;     //向daem请求获取本系统服务响应

//定义SCA消息参数
static const char *SCA_MSGPARAM_ALL =   "ALL";

//定义SCA消息返回值
static const char *SCA_MSGRSLT_SUCCESS =  "SUCCESS";
static const char *SCA_MSGRSLT_FAIL =      "FAIL";

//定义运行状态
static const char *SCA_SVC_STATE_NOT_RUN =    "Not Running";
static const char *SCA_SVC_STATE_WAITING =    "Waiting" ;     //等待被拉起
static const char *SCA_SVC_STATE_STARTING =   "Starting";
static const char *SCA_SVC_STATE_RUNNING =    "Running";
static const char *SCA_SVC_STATE_STOPPING =   "Stopping";
static const char *SCA_SVC_STATE_STOPPED  =   "Stopped";
static const char *SCA_SVC_STATE_FAILED =     "Failed" ;     //拉起(多次)失败

//服务失败原因，用于告警定位信息
static const char *SCA_FAIL_REASON_COREDUMP   =   "Service Coredump";
static const char *SCA_FAIL_REASON_HB_LOSS    =   "Heartbeat Loss";
static const char *SCA_FAIL_REASON_START_FAIL =   "Start Failed";
static const char *SCA_FAIL_REASON_AB_RUN     =   "Abnormal Running";

static const char *SCA_SVC_STATE_HEARTBEAT_TIMEOUT = "Heartbeat Timeout" ; //断连,状态未知,通知业务时isrunning=false

#define KAY_VAL_MSG_LIST "ubp.platform.sca.SyncInfoMsgList"

int KVMsgToMap(IMessage *aMsg, std::map<std::string, std::string> &aMap);
int KVMsgFromMap(IMessage *aMsg, const std::map<std::string, std::string> &aMap);
void DebugPrint(std::map<std::string, std::string> &aMap);
ACE_INT32 Reset_euid(const char *os_user);
ACE_INT32 Reset_uid(const char *os_user);
void sys_error_handle(int signum);
void set_core_info_proc_name(const std::string & proc_name);

void ProfDump(int signum);

static const ACE_INT32 CHECK_STATE_INTERVAL = 10;   //服务状态检测周期（seconds）
static const ACE_INT32 PUB_SVC_STATE_INTERVAL = 30;	//定时广播所有服务状态时间间隔
static const ACE_INT32 DEFAULT_SERVICE_INIT_WAITTIME =  45; //默认单个服务启动最长等待时间单位秒
static const ACE_INT32 DEFAULT_SERVICE_FINI_WAITTIME =  30; //默认单个服务停止最长等待时间单位秒
static const ACE_INT32 ALL_SERVICE_INIT_WAITTIME =  120; //所有服务启动最长等待时间单位秒
static const ACE_INT32 ALL_SERVICE_FINI_WAITTIME =  60; //所有服务停止最长等待时间单位秒
static const ACE_INT32 MAX_RETRY_TIMES =  100; //服务失败默认拉起次数

static const char* CODE_TYPE_JAVA= "java";
static const char *CODE_TYPE_CPP= "cplus";

#endif  //PLATFORM_MODULES_SCA_SCA_COMMON_HPP_
