#include "../util/RenderUtil.h"
#include "mediastreamer2/mediastream.h"
#include "SharedMemory.h"
#include "mutex_locker.h"
#include "eLTE_Error.h"
#include <process.h>
#include <algorithm>
#include "eSDK_Securec2.h"
#include "logsrv.h"
#include "msp_common_def.h"
#include "mediamanager.h"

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

void ShareMemoryBufMgr::AdjustOutRect()
{
	double xr = (double)frameInfo[writeItem].winWidth / (double)frameInfo[writeItem].srsWidth;
	double yr = (double)frameInfo[writeItem].winHeight / (double)frameInfo[writeItem].srsHeight;
	if (xr > yr) {
		frameInfo[writeItem].frameWidth = int(frameInfo[writeItem].srsWidth*yr);
		frameInfo[writeItem].frameHeight = frameInfo[writeItem].winHeight;
	} else {
		frameInfo[writeItem].frameWidth = frameInfo[writeItem].winWidth;
		frameInfo[writeItem].frameHeight = int(frameInfo[writeItem].srsHeight*xr);
	}
	frameInfo[writeItem].frameWidth = (frameInfo[writeItem].frameWidth / 16) * 16;
	frameInfo[writeItem].frameHeight = (frameInfo[writeItem].frameHeight / 16) * 16;
}

bool ShareMemoryBufMgr::ScalerVideoFrame(YuvFrame* frame, unsigned char *buf)
{
	AdjustOutRect();

	try {
		MSScalerContext *sws = NULL;
		sws = ms_video_scalercontext_init(frameInfo[writeItem].srsWidth, frameInfo[writeItem].srsHeight, MS_YUV420P,
			frameInfo[writeItem].frameWidth, frameInfo[writeItem].frameHeight, MS_YUV420P,
			MS_YUVFAST, NULL, NULL, NULL);
		if (!sws) {
			MSP_LOG_ERROR << "ms_video_scalercontext_init fail!";
			return false;
		}

		int strides[4];
		strides[0] = frameInfo[writeItem].frameWidth;
		strides[1] = frameInfo[writeItem].frameWidth / 2;
		strides[2] = frameInfo[writeItem].frameWidth / 2;
		strides[3] = 0;

		unsigned char* planes[4];
		planes[0] = buf;
		planes[1] = planes[0] + frameInfo[writeItem].frameWidth * frameInfo[writeItem].frameHeight;
		planes[2] = planes[1] + (frameInfo[writeItem].frameWidth * frameInfo[writeItem].frameHeight) / 4;
		planes[3] = 0;

		if (ms_video_scalercontext_convert(sws, frame->planes, frame->strides, 0, frame->h, planes, strides) < 0) {
			MSP_LOG_ERROR << "ms_video_scalercontext_convert fail!";
			return false;
		}

		if (sws) {
			ms_video_scalercontext_free(sws);
			sws = NULL;
		}
	}
	catch (...) {
		MSP_LOG_ERROR << "ms_video_scalercontext_convert excepton!";
		return false;
	}
	return true;
}

bool ShareMemoryBufMgr::AbnormalSize()
{
	if (frameInfo[writeItem].srsWidth == 0
		|| frameInfo[writeItem].srsHeight == 0
		|| frameInfo[writeItem].winWidth == 0
		|| frameInfo[writeItem].winHeight == 0
		|| frameInfo[writeItem].srsWidth < frameInfo[writeItem].winWidth
		|| frameInfo[writeItem].srsHeight < frameInfo[writeItem].winHeight)
	{
		return true;
	}
	return false;
}

void ShareMemoryBufMgr::CopyVideoFrame(YuvFrame* frame, unsigned char *buf)
{
	int yuvYLen = frameInfo[writeItem].srsWidth * frameInfo[writeItem].srsHeight;
	int yuvULen = frameInfo[writeItem].srsWidth * frameInfo[writeItem].srsHeight / 4;
	int yuvVLen = frameInfo[writeItem].srsWidth * frameInfo[writeItem].srsHeight / 4;

	//y
	eSDK_MEMCPY(buf, yuvYLen, frame->planes[0], yuvYLen);
	buf += yuvYLen;
	//u
	eSDK_MEMCPY(buf, yuvULen, frame->planes[1], yuvULen);
	buf += yuvULen;
	//v
	eSDK_MEMCPY(buf, yuvVLen, frame->planes[2], yuvVLen);

	frameInfo[writeItem].frameWidth = frameInfo[writeItem].srsWidth;
	frameInfo[writeItem].frameHeight = frameInfo[writeItem].srsHeight;
}

bool ShareMemoryBufMgr::WriteData(YuvFrame* frame, void* buf)
{
	if (!CanWrite()) {
		MSP_LOG_ERROR << "!CanWrite()";
		return false;
	}

	if (FormatWrong(frame)) {
		MSP_LOG_ERROR << "!FormatWrong()";
		return false;
	}

	frameInfo[writeItem].srsWidth = width;
	frameInfo[writeItem].srsHeight = hight;
	frameInfo[writeItem].winWidth = winWidth;
	frameInfo[writeItem].winHeight = winHeight;
	frameInfo[writeItem].frameWidth = width;
	frameInfo[writeItem].frameHeight = hight;

	int yuvYLen = width * hight;
	int  frameLen = (yuvYLen * 3) / 2;
	unsigned char* witeBuf = (unsigned char*)buf + sizeof(ShareMemoryBufMgr) + frameLen*writeItem;
	dataPos = sizeof(ShareMemoryBufMgr);

	if (AbnormalSize()) {
		CopyVideoFrame(frame, witeBuf);
	} else {
		if (!ScalerVideoFrame(frame, witeBuf)) {
			CopyVideoFrame(frame, witeBuf);
		}
	}

    MarkWrited();
    updateItem(writeItem);

    return true;
}

YuvFrame* ShareMemoryBufMgr::ReadData(void* shareBuf)
{
	int curReadItem = (readItem - 1 + itemNum) % itemNum;

    YuvFrame *frame = new YuvFrame;
    frame->w = width;
    frame->h = hight;

    int yuvYLen = width * hight;
    int yuvULen = width * hight / 4;
    int yuvVLen = width * hight / 4;

    int frameLen = (width * hight * 3) / 2;
    unsigned char *buf = new unsigned char[frameLen + 10];

    unsigned char* readBuf = (unsigned char*)shareBuf + sizeof(ShareMemoryBufMgr) + frameLen * curReadItem;
    eSDK_MEMCPY(buf, frameLen, readBuf, frameLen);

    frame->planes[0] = readBuf;
    frame->planes[1] = readBuf + yuvYLen;
    frame->planes[2] = readBuf + yuvYLen + yuvULen;

    return frame;
}

SharedMemory::SharedMemory(const std::string& strFileName)
	: m_hFileHandle(NULL)
	, m_pBuffer(NULL)
	, m_writeDataNotify(NULL)
	, m_strFileName(strFileName)
	, m_Thread(NULL)
	, m_ThreadId(0)
	, m_bRun(0)
{
	m_memoryMutex = CREATE_MUTEX();
}

void SharedMemory::CreateVideoSharedMemory(std::string strId, const int memorySize)
{
    std::string strTemp;
    strTemp.append("Local\\");
    strTemp.append(strId);

    SECURITY_ATTRIBUTES SecAttr;
    SECURITY_DESCRIPTOR SecDesc;

    SecAttr.nLength = sizeof(SecAttr);
    SecAttr.bInheritHandle = FALSE;
    SecAttr.lpSecurityDescriptor = &SecDesc;

    MSP_LOG_INFO << " CreateVideoSharedMemory userid: " << strTemp.c_str();

    InitializeSecurityDescriptor(&SecDesc, SECURITY_DESCRIPTOR_REVISION);
    SetSecurityDescriptorDacl(&SecDesc, TRUE, 0, FALSE);
    m_hFileHandle = CreateFileMapping(INVALID_HANDLE_VALUE, NULL, PAGE_READWRITE | SEC_COMMIT, 0, memorySize, strTemp.c_str());
    if (m_hFileHandle == NULL) {
        MSP_LOG_ERROR << "CreateFileMapping fail "<<GetLastError();
    } else {
        MSP_LOG_INFO << "memory len: " << memorySize;
        MSP_LOG_INFO << "CreateFileMapping success " << GetLastError();
    }

    return;
}

void SharedMemory::DeleteVideoSharedMemory(std::string strId)
{

    CloseHandle(m_hFileHandle);
    m_hFileHandle = NULL;

}

bool  SharedMemory::ResolutionChangedHanndle(YuvFrame* frame)
{
    if (frame->w == m_pShareMemoryBuf->width && frame->h == m_pShareMemoryBuf->hight) {
        return true;
    }

    MSP_LOG_INFO << "Resolution Changed!";

    if (!m_pShareMemoryBuf->IsEmpty()) {
        MSP_LOG_INFO << "ResolutionChangedHanndle IsEmpty false";
        return false;
    }

    initShareMemoryBuf(frame, m_pShareMemoryBuf->dataLen + sizeof(ShareMemoryBufMgr));

    MSP_LOG_INFO << "itemNum: " << m_pShareMemoryBuf->itemNum;

    if (m_pShareMemoryBuf->itemNum <= 0) {
        MSP_LOG_INFO << "ResolutionChangedHanndle itemNum <= 0";
        return false;
    }

    return true;

}

bool SharedMemory::sendData(YuvFrame* frame)
{
    if (NULL == frame) {
        MSP_LOG_ERROR << "NULL == frame";
        return false;
    }

    if (NULL == m_hFileHandle) {
        //y  w*h v w*h/4 u w*h/4
        int frameLen = frame->w * frame->h + frame->w * frame->h / 4 + frame->w * frame->h / 4;
        int memorySize = sizeof(ShareMemoryBufMgr) + MAX_FRAMES*frameLen + 10;

        MSP_LOG_INFO << "memorySize: " << memorySize;
        if (InitResource(memorySize) != eLTE_SVC_ERR_SUCCESS) {
            m_hFileHandle = NULL;
            MSP_LOG_ERROR << "InitResource() fail";
            return false;
        }

        initShareMemoryBuf(frame, memorySize);
    }

    if (!ResolutionChangedHanndle(frame)) {
        return false;
    }

    if (m_hFileHandle != NULL) {
		MutexLocker Locker(m_memoryMutex);
        m_pShareMemoryBuf->WriteData(frame, m_pBuffer);
    }

    SetEvent(m_writeDataNotify);
    return true;
}

void SharedMemory::initShareMemoryBuf(YuvFrame* frame, int shareMemoySize)
{
    m_pShareMemoryBuf = (ShareMemoryBufMgr*)m_pBuffer;
    m_pShareMemoryBuf->width = frame->w;
    m_pShareMemoryBuf->hight = frame->h;
    m_pShareMemoryBuf->readItem = 0;
    m_pShareMemoryBuf->writeItem = 0;
    m_pShareMemoryBuf->dataLen = shareMemoySize - sizeof(ShareMemoryBufMgr);
    m_pShareMemoryBuf->data = (unsigned char*)m_pBuffer + sizeof(ShareMemoryBufMgr);
    int frameLen = frame->w * frame->h + frame->w * frame->h / 4 + frame->w * frame->h / 4;
    m_pShareMemoryBuf->itemNum = m_pShareMemoryBuf->dataLen / frameLen;
    
    if (m_pShareMemoryBuf->itemNum > MAX_ITEM_NUM) {
        m_pShareMemoryBuf->itemNum = MAX_ITEM_NUM;
    }

    for (int i = 0; i < m_pShareMemoryBuf->itemNum; i++) {
        m_pShareMemoryBuf->frameInfo[i].state = 0;
    }
    
}

int SharedMemory::InitResource(const int memorySize)
{
	std::string strTemp;
	strTemp.append("Local\\");
	strTemp.append(m_strFileName);

    if (NULL == m_hFileHandle) {
        CreateVideoSharedMemory(m_strFileName, memorySize);
    }

	if(NULL == m_hFileHandle) {
        MSP_LOG_ERROR << "OpenFileMapping failed" << GetLastError();
		return eLTE_SVC_ERR_NULL_POINTER;
	}

	m_pBuffer = MapViewOfFile(m_hFileHandle, FILE_MAP_WRITE, 0, 0, 0);
	if(NULL == m_pBuffer) {
        MSP_LOG_ERROR << "MapViewOfFile failed";
		return eLTE_SVC_ERR_NULL_POINTER;
	}

    m_writeDataNotify = ::CreateEvent(NULL, FALSE, FALSE, strTemp.append("_WriteDataNotify").c_str());
	if(NULL == m_writeDataNotify) {
        MSP_LOG_ERROR << "OpenEventFull failed";
		return eLTE_SVC_ERR_NULL_POINTER;
	}
	
	return eLTE_SVC_ERR_SUCCESS;
}

SharedMemory::~SharedMemory(void)
{
	try
	{
		MSP_LOG_INFO << "~SharedMemory enter";
		if (m_pBuffer) {
			if (UnmapViewOfFile(m_pBuffer)) {
				MSP_LOG_INFO << "~SharedMemory UnmapViewOfFile true";
			}
			m_pBuffer = NULL;
			MSP_LOG_INFO << "~SharedMemory m_pBuffer";
		}

		if (m_hFileHandle) {
			if (CloseHandle(m_hFileHandle)) {
				MSP_LOG_INFO << "~SharedMemory m_hFileHandle true";
			}
			m_hFileHandle = NULL;
			MSP_LOG_INFO << "~SharedMemory m_hFileHandle";
		}

		if(m_writeDataNotify) {
			CloseHandle(m_writeDataNotify);
            m_writeDataNotify = NULL;
		}

		DESTROY_MUTEX(m_memoryMutex);
	}
	catch (...)
	{
		
	}
}//lint !e1579

int SharedMemory::snapshot(std::string& snapshotPath, std::string& snapshotFormat)
{
	MSP_LOG_INFO << "SharedMemory::snapshot enter";

	if (m_pShareMemoryBuf == NULL) {
		MSP_LOG_ERROR << "m_pShareMemoryBuf == NULL";
		return -1;
	}

	MutexLocker Locker(m_memoryMutex);
	YuvFrame* pYuvFrame = m_pShareMemoryBuf->ReadData(m_pBuffer);
	Locker.~MutexLocker();
	if (pYuvFrame == NULL) {
		MSP_LOG_ERROR << "pYuvFrame == NULL";
		return -1;
	}

	unsigned long format = eLTE_SNAPSHOT_BMP;
	if (!snapshotFormat.compare("jpg")) {
		format = eLTE_SNAPSHOT_JPG;
	}
	
	return RenderUtil::SaveSnapshot(pYuvFrame, snapshotPath, format);
}


#include <atlimage.h> 

void SharedMemory::RelativePathToAbsolute(std::string& strPath)
{
	if (PathIsRelative(strPath.c_str())) {
		std::string strSvc = GetServicePath();
		strSvc.append(strPath);
		strPath = strSvc;
	}
}

std::string SharedMemory::GetServicePath()
{
	char path[MAX_PATH] = { 0 };
	GetModuleFileName(NULL, path, MAX_PATH);
	std::string strPath(path);
	strPath = strPath.substr(0, strPath.rfind("\\") + 1);
	return strPath;
}

bool SharedMemory::GetParentPath(std::string& childPath, std::string& parentPath)
{
	// 除去结尾的"\\"
	while ('\\' == childPath.back()) {
		childPath = childPath.substr(0, childPath.rfind("\\"));
	}

	// 获取上级目录
	parentPath = childPath.substr(0, childPath.rfind("\\"));

	// 不存在的目录
	if (parentPath == childPath)
	{
		MSP_LOG_ERROR << "parent not exists!";
		return false;
	}

	return true;
}

bool SharedMemory::CreateDirector(const std::string strPath, const std::string parentPath)
{
	if (PathFileExists(parentPath.c_str())) {
		return CreateDirectoryA(strPath.c_str(), NULL);
	}

	// 如果前面的目录不存在，则先创建前面的目录
	if (CreateMultipleDirectory(parentPath)) {
		// 前面目录创建好了以后，则再创建后面的目录
		return CreateMultipleDirectory(strPath);
	}

	return false;
}

bool SharedMemory::CreateMultipleDirectory(const std::string& path)
{
	std::string strPath(path);

	// 判断空
	if (strPath.empty()) {
		return false;
	}
	// 如果已经存在返回成功
	if (PathFileExists(strPath.c_str())) {
		return true;
	}

	std::string parentPath("");
	if (!GetParentPath(strPath, parentPath)) {
		return false;
	}

	return CreateDirector(strPath, parentPath);
}

std::string SharedMemory::GetSavePath(const std::string& strSnapshotPath)
{
	std::string strSavePath("");
	size_t index = strSnapshotPath.find_last_of("\\");
	if (std::string::npos != index) {
		strSavePath = strSnapshotPath.substr(0, index);
		// 相对路径转绝对路径
		RelativePathToAbsolute(strSavePath);
		if (!CreateMultipleDirectory(strSavePath)) {
			//UBP_MEDIA_SDK_ERROR("CreateMultipleDirectory " << strSnapshotPath.c_str() << " failed, GetLastError" << GetLastError());
		}
		strSavePath.append(strSnapshotPath.substr(index));
	}
	return strSavePath;
}
