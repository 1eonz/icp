/********************************************************************
filename    :    yuvframeBuffer.h
author      :    caohui cwx1035118
created     :    2021/10/26
description :    yuv数据缓存使用管理类
copyright   :    Copyright (c) 2012-2016 td Tech.Co.,Ltd
*********************************************************************/

#ifndef __ELTE_YUV_FRAME_BUFFER_H__
#define __ELTE_YUV_FRAME_BUFFER_H__


#include "mutex_locker.h"

typedef int               ELTE_INT32;
typedef unsigned int      ELTE_UINT32;
typedef char              ELTE_CHAR;
typedef unsigned char     ELTE_UCHAR;
typedef void              ELTE_VOID;
typedef unsigned long     ELTE_ULONG;
typedef unsigned short    ELTE_USHORT;
typedef long long		  ELTE_INT64;


class ImageWrapper
{
public:
	virtual ~ImageWrapper();

	unsigned char* _rawdata;
	bool done;
	bool m_bImageValidFlag;
	int w;
	int h;
};

typedef ImageWrapper node_t;

#define IMAGE_COUNT 5

typedef struct __roque_t
{
	node_t* base[IMAGE_COUNT]; //to define a node_t* []
	int max_size;
	int head;
	int tail;
}roque_t;

class yuvFrameBuf
{
public:
	yuvFrameBuf();
	~yuvFrameBuf();

	ImageWrapper* alloc_picbuf(int len);
	void release_picbuf();
	void clear_picbuf();
	ImageWrapper* peek_picbuf();
	roque_t* getPicbuf() const;
	bool initiated();

	void InitPixmapBMPInfo();
	void SetPixmapBMPSizeInfo(UINT32 uiBMPWidth, UINT32 uiBMPHeight);
	unsigned long restartRenderStat();
	int getRgbLen() { return rgblen; };
	void validData(ImageWrapper* pImageWrapper, bool bValue);

private:
	roque_t picbuf;
	bool picbuf_initiated;
	int rgblen;

public:

	BITMAPINFOHEADER m_biPixmap;
	BITMAPFILEHEADER m_bfPixmap;

	unsigned long stat_produced;
	unsigned long stat_producefail;
	unsigned long stat_producefail_total; /* V1123.10: cumulative drop counter for throttled logging */
	bool snapshot_requested;
	HANDLE         RenderAccessMutex;
};


#endif //__ELTE_YUV_FRAME_BUFFER_H__
