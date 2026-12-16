//
// Created by cwx1035118 on 2022/6/7.
//

#include "common/msp_common_def.h"
#include "mediamanager.h"

#ifndef ESDK_MSP_RENDER_UTIL_H
#define ESDK_MSP_RENDER_UTIL_H
#pragma once

typedef int               ELTE_INT32;
typedef unsigned int      ELTE_UINT32;
typedef char              ELTE_CHAR;
typedef unsigned char     ELTE_UCHAR;
typedef void              ELTE_VOID;
typedef unsigned long     ELTE_ULONG;
typedef unsigned short    ELTE_USHORT;
typedef long long		  ELTE_INT64;

#define FREE_ARRAY(pArray) \
	delete [] pArray;		\
	pArray = NULL;		\
	if (NULL == pArray){} \

#define RELEASE_RESOURCE(postStream,hBmpGlobal,pRGBData) \
	postStream->Release();	\
	postStream = NULL;		\
	GlobalFree(hBmpGlobal);	\
	hBmpGlobal = NULL;		\
	delete [] pRGBData;		\
	pRGBData = NULL;		\
	if (NULL == postStream && NULL == hBmpGlobal && NULL == pRGBData){} \


// 抓图类型
typedef enum
{
	eLTE_SNAPSHOT_INVALID = 0,
	eLTE_SNAPSHOT_JPG,				// JPG 格式
	eLTE_SNAPSHOT_BMP				// BMP 格式
} eLTE_SNAPSHOT_FORMAT_E;

class RenderUtil
{
public:
	static ELTE_INT32 ConvertYUV420ToRGB(YuvFrame* frame, ELTE_UCHAR* pData);
	static ELTE_INT32 ReverseConvertYUV420ToRGB(YuvFrame* frame, ELTE_UCHAR* pData);
	//static int SaveSnapshot(YuvFrame* frame, const std::string& strSnapshotPath, const unsigned long& ulSnapshotFormat);
	// static std::string GetTimeFormatyyyyMMddhhmmssddd();	//aaron_arm
	static bool static_ScalerVideoFrame(YuvFrame* frame, unsigned char* buf, int dstWidth, int dstHeight);
private:


};
#endif //ESDK_MSP_RENDER_UTIL_H
