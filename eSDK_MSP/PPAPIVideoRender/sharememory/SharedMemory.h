/********************************************************************
filename    :    SharedMemory.h
author      :    zhangziqian wx229156
created     :    2015/06/16
description :    eLTE SDK内存共享客户类
copyright   :    Copyright (c) 2012-2016 Huawei Tech.Co.,Ltd
history     :    2015/06/16 初始版本
*********************************************************************/

#ifndef __ELTE_SHARED_MEMORY_H__
#define __ELTE_SHARED_MEMORY_H__
#include <string>
#include <queue>
#include "eLTE_Types.h"
#include "mutex_locker.h"

static const int MAX_FRAMES = 5;
#define SHARE_MEMORY_SIZE 5242880 //5*1024*1024

typedef void (*logfunc)(void*handle, char* str);

typedef struct {
	int srsWidth;
	int srsHeight;
	int winWidth;
	int winHeight;
	int frameWidth;
	int frameHeight;
	int state;
}FrameInfo;

typedef struct ShareMemoryBufMgr
{
	int width;
	int hight;
	int winWidth;
	int winHeight;
    int itemNum;
    int readItem;
    int writeItem;
	FrameInfo frameInfo[5];
    int dataLen;
	int dataPos;
    unsigned char *data;

    ShareMemoryBufMgr();
    ~ShareMemoryBufMgr();

    bool IsEmpty();
    bool IsFull();
    bool CanRead() { return 1 == frameInfo[readItem].state; }
    bool CanWrite() { return 0 == frameInfo[writeItem].state; }
    bool FormatWrong(YuvFrame* frame);

    void MarkWrited();
    void markReaded();
    void updateItem(int &item);

    bool WriteData(YuvFrame* frame);
    YuvFrame* ReadData(ELTE_VOID* buf);
	void SetWindowsSize(int width, int height);
}ShareMemoryBufMgr;

class SharedMemory
{
public:
	SharedMemory(const std::string& strFileName);
	virtual ~SharedMemory();
private:
	SharedMemory();
public:
	//创建接受数据线程
	ELTE_INT32 StartRevMsg();
	//停止接受数据线程
	ELTE_INT32 StopRevMsg();
	//初始化资源，打开内存共享、锁以及事件
	ELTE_INT32 InitResource();

    YuvFrame* PopYuvFrame();

    void SetLogfunc(logfunc fun) {
        logPrint = fun;
    }

    void setHandle(void* handle) {
        this->handle = handle;
    }

    void ResetUserid(std::string userId);

	void StopReadData() { stopReadData = true; }
	void StartReadData() { stopReadData = false; }

	void SetWindowsSize(int width, int height);

	//清除所有视频流数据
	ELTE_VOID ClearYuvFrames();
private:

	ELTE_VOID DoRevMsg();
	//接受数据线程
	static ELTE_UINT32 __stdcall RevMsgThread(ELTE_VOID* param);

private:
	//事件入列
	ELTE_VOID PushYuvFrame(YuvFrame* pYuvFrame);
	ELTE_VOID DeleteYuvFrame(YuvFrame* pYuvFrame) const;

    void destoryShareMeory();

private:
	HANDLE         m_hFileHandle;
	ELTE_VOID*     m_pBuffer;
	HANDLE         m_writeDataNotify;
	std::string    m_strFileName;

	HANDLE         m_revThread;
	ELTE_UINT32    m_revThreadId;
	ELTE_INT32     m_bStopRevThtread;
	
	//取视频流
	HANDLE m_Thread;
	ELTE_UINT32 m_ThreadId;
	ELTE_INT32 m_bRun;

	HANDLE m_ThreadForDraw;
	ELTE_UINT32 m_ThreadIdForDraw;
	ELTE_INT32 m_bRunFroDraw;

	MUTEX_HANDLE   m_MutexYuvFrameQueue;
	MUTEX_HANDLE   m_MutexCurYuvFrame;
	std::queue<YuvFrame*> m_yuvFrameQueue;

    logfunc logPrint;
    void* handle;

    ShareMemoryBufMgr* m_pShareMemoryBuf;
    MUTEX_HANDLE shareMemoryMutex;
	bool stopReadData;
};

#endif
