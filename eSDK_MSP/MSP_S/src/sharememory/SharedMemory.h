/********************************************************************
filename    :    SharedMemory.h
author      :    zhangyuzhou zwx511223
created     :    2020/6/10
description :    ppapi内存共享服务类
copyright   :    Copyright (c) 2012-2016 td Tech.Co.,Ltd
*********************************************************************/

#ifndef __ELTE_SHARED_MEMORY_H__
#define __ELTE_SHARED_MEMORY_H__


#include "mutex_locker.h"
#include "mediamanager.h"
#include "RenderUtil.h"

static const int MAX_FRAMES = 5;

typedef struct {
	int srsWidth;
	int srsHeight;
	int winWidth;
	int winHeight;
	int frameWidth;
	int frameHeight;
	int state;// 1 有数据 0无数据
}FrameInfo;

const int MAX_ITEM_NUM = 5;
typedef struct ShareMemoryBufMgr
{
	int width;
	int hight;
	int winWidth;
	int winHeight;
    int itemNum;
    int readItem;
    int writeItem;
	FrameInfo frameInfo[MAX_ITEM_NUM];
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
	void AdjustOutRect();
	bool ScalerVideoFrame(YuvFrame* frame, unsigned char *buf);
	bool AbnormalSize();
	void CopyVideoFrame(YuvFrame* frame, unsigned char *buf);

    bool WriteData(YuvFrame* frame, void* buf);
    YuvFrame* ReadData(void* shareBuf);

}ShareMemoryBufMgr;

class SharedMemory
{
public:
	SharedMemory(const std::string& strFileName);
	virtual ~SharedMemory(void);
private:
	SharedMemory();
public:
	//初始化资源，创建内存共享、锁以及事件
	int InitResource(const int memorySize);

    bool sendData(YuvFrame* frame);

	int snapshot(std::string& snapshotPath, std::string& snapshotFormat);
private:
    void CreateVideoSharedMemory(std::string strId, const int memorySize);
    void DeleteVideoSharedMemory(std::string strId);

    void initShareMemoryBuf(YuvFrame* frame, int shareMemoySize);

	void RelativePathToAbsolute(std::string& strPath);
	std::string GetServicePath();
	bool GetParentPath(std::string& childPath, std::string& parentPath);
	bool CreateDirector(const std::string strPath, const std::string parentPath);
	bool CreateMultipleDirectory(const std::string& path);
	std::string GetSavePath(const std::string& strSnapshotPath);

	bool ResolutionChangedHanndle(YuvFrame* frame);
private:
	HANDLE         m_hFileHandle;
    HANDLE         m_hCreateFileHandle;
	void*          m_pBuffer;
	HANDLE         m_writeDataNotify;
	HANDLE         m_memoryMutex;

	std::string    m_strFileName;

	// 发视频流
	HANDLE m_Thread;
	unsigned m_ThreadId;
	int m_bRun;

    ShareMemoryBufMgr* m_pShareMemoryBuf;
};

#endif
