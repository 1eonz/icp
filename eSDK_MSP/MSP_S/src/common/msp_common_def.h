#ifndef MSP_COMMON_DEF_H
#define MSP_COMMON_DEF_H
#pragma once
#define MSP_TRUE (1)
#define MSP_FALSE (0)

#define MSP_OK (0)
#define MSP_ERR (-1)

#define MSP_VOID (void)
#define MSP_NULL (0)

#define MSP_INVALID_HANDLE unsigned int(-1)

/*unuse var*/
#define UNUSED(VAR) (VAR)

/*iconv: Maximum length of the transcoding path*/
#define MAX_PATH_LENGTH   1000

/* MSP mode of video window*/
#define WINDOW_MODE_TYPE	0
#define PLUGINS_MODE_TYPE	1
#define WSSFLOW_MODE_TYPE	2

/* MSP type of video render player*/
#define QT_WINDOW_TYPE		1
#define PUSH_FLOW_TYPE		2

//VideoRender 缓存大小宏定义
#define RENDERPLAYERS_MAX_LIST_SIZE			5
#define MAX_WSSFLOW_SLICE					100  
//13271040 = 4096 * 2160 * 3 / 2
#define YUV_4K_SIZE							13271050
//3110400 = 1920 * 1080 * 3 / 2
#define YUV_1080P_SIZE						3110410
#endif //MSP_COMMON_DEF_H

//截图 相关
const int MAX_PATH_LEN = 1000;

#define	SnapShotOpt_SaveNow		0
#define	SnapShotOpt_SaveAfter	1


#define MAX_IP_LEN 20
#define MSP_NO_RSP -1
#define MSP_FAILED 1


#ifndef NULL
#define NULL 0
#endif

typedef int INT32;
typedef unsigned int UINT32;
typedef long long INT64;
typedef unsigned long long UINT64;


typedef enum MSP_RSP_ERROR_CODE {
    MSP_DEFAULT_ERROR = -1,
    MSP_SUCCESS = 0,
    MSP_ERR_CODE_NULL_PTR,
    MSP_ERR_RESOURCE_EXIST,
    MSP_ERR_RESOURCE_NOT_EXIST,
    MSP_ERR_NO_RESOURCE,
    MSP_ERR_INVALID_PARAM,
    MSP_ERR_INVALID_FILE_NOT_EXIST,
    MSP_ERR_INVALID_PERMISSION,
    MSP_ERR_DISKFREESPACES_INSUFFICIENT,
    MSP_ERR_INVALID_PATH,
	MSP_ERR_FOR_OTHER_REASON
} ErrorCode;

//http socket define
#define MAX_PATH_LENGTH 1000