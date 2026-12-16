
#include "SharedMemory.h"
#include "eLTE_Error.h"
#include <process.h>
#include <sddl.h>
#include <sstream>
#include "eSDK_Securec2.h"
#include "ppapi/cpp/instance.h"
#include <cstring>

#define WAIT_STOP_THREAD_TIME 3*1000
#define STREAM_MAX_SIZE		  10

long long String2LL(const std::string& str)
{
    std::stringstream strStream;
    strStream << str;
    long long LonglongTmp = 0;
    strStream >> LonglongTmp;
    return LonglongTmp;
}


ShareMemoryBufMgr::ShareMemoryBufMgr()
{

}

ShareMemoryBufMgr::~ShareMemoryBufMgr()
{

}

bool ShareMemoryBufMgr::IsEmpty()
{
    for (int i = 0; i < itemNum; i++) {
        if (frameInfo[i].state) {
            return false;
        }
    }
    return true;
}

bool ShareMemoryBufMgr::IsFull()
{
    for (int i = 0; i < itemNum; i++) {
        if (!frameInfo[i].state) {
            return false;
        }
    }
    return true;
}

bool ShareMemoryBufMgr::FormatWrong(YuvFrame* frame)
{
    if (frame->w != width || frame->h != hight) {
        return true;
    }

    return false;
}

void ShareMemoryBufMgr::MarkWrited()
{
    if (writeItem >= itemNum || writeItem < 0) {
        return;
    }

	frameInfo[writeItem].state = 1;
}

void ShareMemoryBufMgr::markReaded()
{
    if (readItem >= itemNum || readItem < 0) {
        return;
    }

	frameInfo[readItem].state = 0;
}

void ShareMemoryBufMgr::updateItem(int &item)
{
    item = (item + 1) % itemNum;
}


bool ShareMemoryBufMgr::WriteData(YuvFrame* frame)
{
    if (!CanWrite()) {
        return false;
    }

    if (FormatWrong(frame)) {
        return false;
    }

    int yuvYLen = width * hight;
    int yuvULen = width * hight / 4;
    int yuvVLen = width * hight / 4;

    int  frameLen = (yuvYLen * 3) / 2;
    unsigned char* witeBuf = data + frameLen*writeItem;

    //y
    eSDK_MEMCPY(witeBuf, yuvYLen, frame->planes[0], yuvYLen);
    witeBuf += yuvYLen;

    //u
    eSDK_MEMCPY(witeBuf, yuvULen, frame->planes[1], yuvULen);
    witeBuf += yuvULen;

    //v
    eSDK_MEMCPY(witeBuf, yuvVLen, frame->planes[2], yuvVLen);

    MarkWrited();
    updateItem(writeItem);
	return true;
}

YuvFrame* ShareMemoryBufMgr::ReadData(ELTE_VOID* shareBuf)
{
    if (!CanRead()) {
        return false;
    }

    YuvFrame *frame = new YuvFrame;
    frame->w = frameInfo[readItem].frameWidth;
    frame->h = frameInfo[readItem].frameHeight;
	int srsFrameLen = (frameInfo[readItem].srsHeight*frameInfo[readItem].srsWidth * 3) / 2;

    int yuvYLen = frame->w * frame->h;
    int yuvULen = frame->w * frame->h / 4;

    int frameLen = (frame->w * frame->h * 3) / 2;
    unsigned char *buf = new unsigned char[frameLen + 10];

    unsigned char* readBuf = (unsigned char*)shareBuf + dataPos + srsFrameLen * readItem;
    eSDK_MEMCPY(buf, frameLen, readBuf, frameLen);

    frame->planes[0] = buf;
    frame->planes[1] = buf + yuvYLen;
    frame->planes[2] = buf + yuvYLen + yuvULen;

    markReaded();
    updateItem(readItem);

    return frame;
}

void ShareMemoryBufMgr::SetWindowsSize(int width, int height)
{
	winWidth = width;
	winHeight = height;

}

SharedMemory::SharedMemory(const std::string& strFileName)
	: m_hFileHandle(NULL)
	, m_pBuffer(NULL)
	, m_writeDataNotify(NULL)
	, m_strFileName(strFileName)
	, m_revThread(NULL)
	, m_revThreadId(0)
	, m_bStopRevThtread(FALSE)
	, m_Thread(NULL)
	, m_ThreadId(0)
	, m_bRun(FALSE)
	,m_ThreadForDraw(NULL)
	,m_ThreadIdForDraw(0)
	,m_bRunFroDraw(FALSE)
    ,m_pShareMemoryBuf(NULL)
	,stopReadData(false)
{
	m_MutexYuvFrameQueue = CREATE_MUTEX();
	m_MutexCurYuvFrame = CREATE_MUTEX();
    shareMemoryMutex = CREATE_MUTEX();
}

void SharedMemory::destoryShareMeory()
{
	logPrint(handle, "~destoryShareMeory\n");

	m_pShareMemoryBuf = NULL;
	 
    (void)UnmapViewOfFile(m_pBuffer);
    m_pBuffer = NULL;
    CloseHandle(m_hFileHandle);
    m_hFileHandle = NULL;

    if (m_writeDataNotify)
    {
       CloseHandle(m_writeDataNotify);
       m_writeDataNotify = NULL;
    }
}

void SharedMemory::ResetUserid(std::string userId)
{
    ELTE_INT64 oldUserid = String2LL(m_strFileName);
    ELTE_INT64 newUserid = String2LL(userId);

    MutexLocker Locker(shareMemoryMutex);

    if (oldUserid != newUserid) {
        destoryShareMeory();
        m_strFileName = userId;

        InitResource();

    }

}

SharedMemory::~SharedMemory()
{
	try
	{
		logPrint(handle, "~SharedMemory\n");

		// 停止线程
		if(0 != StopRevMsg())
		{
			return;
		}

        destoryShareMeory();
        ClearYuvFrames();

	}
	catch (...)
	{	

	}
}

int SharedMemory::InitResource()
{
	std::string strTemp;
	strTemp.append("Local\\");
	strTemp.append(m_strFileName);

    m_hFileHandle = OpenFileMapping(SECTION_ALL_ACCESS, FALSE, strTemp.c_str());
	if(NULL == m_hFileHandle)
	{
        logPrint(handle, "OpenFileMapping failed\n");
		return eLTE_SDK_ERR_CREATE_OBJECT;
    } else {
        logPrint(handle, "OpenFileMapping success\n");
    }

	m_pBuffer = MapViewOfFile(m_hFileHandle, SECTION_ALL_ACCESS, 0, 0, 0);
	if(NULL == m_pBuffer)
	{
        logPrint(handle, "MapViewOfFile fail!");
		return eLTE_SDK_ERR_CREATE_OBJECT;
	}

    m_pShareMemoryBuf = (ShareMemoryBufMgr*)m_pBuffer;
    m_pShareMemoryBuf->data = (unsigned char*)m_pBuffer + sizeof(ShareMemoryBufMgr);

    m_writeDataNotify = ::OpenEvent(EVENT_ALL_ACCESS, FALSE, strTemp.append("_WriteDataNotify").c_str());
	if(NULL == m_writeDataNotify)
	{
        logPrint(handle, "OpenEvent _WriteDataNotify failed\n");
		return eLTE_SDK_ERR_CREATE_OBJECT;
	}

	return eLTE_SDK_ERR_SUCCESS;
}


ELTE_INT32 SharedMemory::StartRevMsg()
{
    logPrint(handle, "StartRevMsg start");
	if (NULL != m_revThread) {
		CloseHandle(m_revThread);
		m_revThread = NULL;
	}

    m_bStopRevThtread = FALSE;

	m_revThread = (HANDLE)_beginthreadex(NULL, 0, RevMsgThread, (void*)this, 0, &m_revThreadId);
	if (NULL == m_revThread) {
		return eLTE_SDK_ERR_CREATE_OBJECT;
	} else {
		m_bStopRevThtread = FALSE;
		return eLTE_SDK_ERR_SUCCESS;
	}
}

ELTE_UINT32 __stdcall SharedMemory::RevMsgThread(ELTE_VOID* param)
{
	if (NULL == param) {
		return eLTE_SDK_ERR_NULL_POINTER;
	}
	SharedMemory* pShareMemory = (SharedMemory*)param;
	// 接受消息
	pShareMemory->DoRevMsg();
	return eLTE_SDK_ERR_SUCCESS;
}

ELTE_VOID SharedMemory::DoRevMsg()
{
	while (!m_bStopRevThtread)
	{
		if (stopReadData) {
			Sleep(20);
			continue;
		}

		WaitForSingleObject(m_writeDataNotify, 5);

		MutexLocker Locker(shareMemoryMutex);

		if (m_pShareMemoryBuf) {
			if (m_pShareMemoryBuf->CanRead()) {
				PushYuvFrame(m_pShareMemoryBuf->ReadData(m_pBuffer));
			}
		}
	}
}

void SharedMemory::SetWindowsSize(int width, int height)
{
	MutexLocker Locker(shareMemoryMutex);

	if (m_pShareMemoryBuf) {
		m_pShareMemoryBuf->SetWindowsSize(width, height);
	}

}

int SharedMemory::StopRevMsg()
{
	logPrint(handle, "StopRevMsg enter");
//	LOG_TRACE();
	m_bStopRevThtread = TRUE;
	if(NULL == m_revThread)
	{
//		LOG_RUN_DEBUG("SharedMemory::Stop rev msg thread success, no thread is running");
		return eLTE_SDK_ERR_SUCCESS;
	}
	ELTE_ULONG ulResult = ::WaitForSingleObject(m_revThread, WAIT_STOP_THREAD_TIME);//lint -e206
	if(0 != ulResult)
	{
//		LOG_RUN_ERROR("SharedMemory::Wait for single object failed.");
	}
	CloseHandle(m_revThread);
	m_revThread = NULL;

	logPrint(handle, "StopRevMsg end");

//	LOG_RUN_DEBUG("SharedMemory::Stop rev msg thread success, thread id[%d]", m_revThreadId);
	m_revThreadId = 0;
	return eLTE_SDK_ERR_SUCCESS;
}

ELTE_VOID SharedMemory::PushYuvFrame(YuvFrame* pYuvFrame)
{
	if(NULL ==  pYuvFrame)
	{
//		LOG_RUN_ERROR("Yuvframe is null.");
        return;
	}

	MutexLocker Locker(m_MutexYuvFrameQueue);

    if (m_yuvFrameQueue.size() > STREAM_MAX_SIZE)
    {
        YuvFrame* pstYuvFrame = m_yuvFrameQueue.front();
        m_yuvFrameQueue.pop();
        delete[] pstYuvFrame->planes[0];
        delete pstYuvFrame;
        pstYuvFrame = NULL;
    }

	m_yuvFrameQueue.push(pYuvFrame);
}

YuvFrame* SharedMemory::PopYuvFrame()
{
	MutexLocker Locker(m_MutexYuvFrameQueue);
	if(0 == m_yuvFrameQueue.size())
	{
		return NULL;
	}

	YuvFrame* pstYuvFrame = m_yuvFrameQueue.front();
	m_yuvFrameQueue.pop();
	return pstYuvFrame;
}



ELTE_VOID SharedMemory::ClearYuvFrames()
{
	MutexLocker Locker(m_MutexYuvFrameQueue);

	while(!m_yuvFrameQueue.empty())
	{
		YuvFrame* pstYuvFrameFront = m_yuvFrameQueue.front();
		if(pstYuvFrameFront)
		{
			m_yuvFrameQueue.pop();
			DeleteYuvFrame(pstYuvFrameFront);
		}
	}
}


ELTE_VOID SharedMemory::DeleteYuvFrame(YuvFrame* pYuvFrame) const
{
	if (pYuvFrame) {
		delete[] pYuvFrame->planes[0];
		delete pYuvFrame;
		pYuvFrame = NULL;
	}
}

