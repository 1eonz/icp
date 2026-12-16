#include <windowsx.h>
#include <thread>
#include <chrono>
#include <boost/thread/locks.hpp>
#include <boost/chrono/chrono.hpp>
#include <boost/thread/thread_time.hpp>

#include "WsManager.h"
#include "RenderUtil.h"
#include "mediamanager.h"
#include "render_player.h"
#include "msp_video_render.h"
#include "eSDK_Securec2.h"
#include "msp_video_render.h"
#include "common/log/logsrv.h"
#include "common/msp_common_def.h"
#include "mediasdk/yuvframeBuffer.h"
#include "mediasdk/include/media_util.h"


MspVideoProjector::MspVideoProjector()
	: resID(0)
    , m_oriCid(0)
    , userId(0)
    , peerUserId(0)
    , m_RenderPlayerNum(0)
    , remoteSharedMemory(NULL)
    , localSharedMemory(NULL)
	, isDspAttach(false)
{
}

MspVideoProjector::MspVideoProjector(const MSISDN64& resID)
    : resID(resID)
    , isDspAttach(false)
    , userId(0)
    , peerUserId(0)
    , remoteSharedMemory(NULL)
    , localSharedMemory(NULL)
    , m_RenderPlayerNum(0)
    , m_oriCid(0)
{
	MSP_LOG_ENTER;
    memset(&m_RenderPlayerList, 0, sizeof(m_RenderPlayerList));
}

MspVideoProjector::~MspVideoProjector()
{
    MSP_LOG_ENTER;
	if (localSharedMemory != NULL) {
		delete localSharedMemory;
	}

	if (remoteSharedMemory != NULL) {
		delete remoteSharedMemory;
	}
    for (int iPot = 0; iPot < m_RenderPlayerNum; iPot++) {
        if (NULL != m_RenderPlayerList[iPot]) {
            m_RenderPlayerList[iPot]->endPlay();
            if (false == VideoRenderPlayerManager_T.deleteVideoRenderPlayer(m_RenderPlayerList[iPot]->getResID())) {
                MSP_LOG_INFO << "VideoRenderPlayerManager_T.deleteVideoRenderPlayer failure cid:" << m_RenderPlayerList[iPot]->getResID() << ", delete m_RenderPlayerList[" << iPot << "].";
                delete m_RenderPlayerList[iPot];
                m_RenderPlayerList[iPot] = NULL;
            }
        }
    }
    MSP_LOG_EXIT;
}


void MspVideoProjector::PPAPIHanldeData(YuvFrame* frame)
{
    if (NULL == frame) {
        return;
    }

    if (frame->type == 1) {
        if (localSharedMemory == NULL) {
            char tmpbuf[100] = { 0 };
            snprintf((char*)tmpbuf, 100, "%I64d", userId);
            MSP_LOG_INFO << tmpbuf;
            localSharedMemory = new SharedMemory(std::string((char*)tmpbuf));
        }
        if (localSharedMemory != NULL) {
            localSharedMemory->sendData(frame);
        }
    } else {
        if (remoteSharedMemory == NULL) {
            char tmpbuf[100] = { 0 };
            snprintf((char*)tmpbuf, 100, "%I64d", peerUserId);
            MSP_LOG_INFO << tmpbuf;
            remoteSharedMemory = new SharedMemory(std::string((char*)tmpbuf));
        }
        if (remoteSharedMemory != NULL) {
            remoteSharedMemory->sendData(frame);
        }
    }

    return ;
}

void MspVideoProjector::SetResourceID(MSISDN64 userId, MSISDN64 peerUserId)
{
    this->userId = userId;
    this->peerUserId = peerUserId;
}

void MspVideoProjector::GetResourceID(MSISDN64& userId, MSISDN64& peerUserId)
{
    userId = this->userId;
    peerUserId = this->peerUserId;
}

void MspVideoProjector::SetSize(int width, int height, int reserved)
{

}

void MspVideoProjector::SetVideoChannel(void* vc)
{

}

bool MspVideoProjector::RenderYUVFrame(YuvFrame* frame, MSISDN64 physicalRid)
{
    for (int iPot = 0; iPot < m_RenderPlayerNum; iPot++) {
        boost::mutex::scoped_lock guard(mutexVideoRenderPlayerChange);
        m_RenderPlayerList[iPot]->BeforePlayYUVFrame(frame, physicalRid);
    }
    return true;
}

RenderControl* MspVideoProjector::getRenderControl()
{
    return NULL;
}

MSISDN64 MspVideoProjector::getPhysical()
{
    return resID;
}

MSISDN64 MspVideoProjector::getLogical()
{
    return resID;
}

void MspVideoProjector::stopRendering()
{
    boost::mutex::scoped_lock guard(mutexVideoRenderPlayerChange);
    for (int iPot = 0; iPot < m_RenderPlayerNum; iPot++) {
        if (NULL != m_RenderPlayerList[iPot]) {
            m_RenderPlayerList[iPot]->stopPlay();
        }
    }
}

int MspVideoProjector::GetRenderPlayerNum()
{
    return m_RenderPlayerNum; 
}

bool MspVideoProjector::InstallVideoRenderPlayer(int cid, VideoRenderPlayer* pVideoRenderPlayer)
{
    boost::mutex::scoped_lock guard(mutexVideoRenderPlayerChange);
    if (NULL != pVideoRenderPlayer && RENDERPLAYERS_MAX_LIST_SIZE > m_RenderPlayerNum) {
        m_RenderPlayerList[m_RenderPlayerNum++] = pVideoRenderPlayer;
        if (0 == m_oriCid) {
            m_oriCid = cid;
        }
        MSP_LOG_INFO << "[InstallVideoRenderPlayer] MspVideoProjector has " << m_RenderPlayerNum  << " VideoRenderPlayers.";
        return true;
    }
    return false;
}

bool MspVideoProjector::UninstallVideoRenderPlayer(int cid, VideoRenderPlayer* pVideoRenderPlayer)
{
    boost::mutex::scoped_lock guard(mutexVideoRenderPlayerChange);
    for (int iPot = 0; iPot < m_RenderPlayerNum; iPot++) {
        if (m_RenderPlayerList[iPot] == pVideoRenderPlayer) {
            pVideoRenderPlayer->endPlay();
            if (false == VideoRenderPlayerManager_T.deleteVideoRenderPlayer(cid)) {
                MSP_LOG_INFO << "[UninstallVideoRenderPlayer] VideoRenderPlayerManager_T.deleteVideoRenderPlayer failure cid:" << cid << ", delete m_RenderPlayerList[" << iPot << "].";
                delete pVideoRenderPlayer;
            }
            m_RenderPlayerList[iPot++] =  NULL;
            for (; iPot < m_RenderPlayerNum; iPot++) {
                m_RenderPlayerList[iPot - 1] = m_RenderPlayerList[iPot];
            }
            m_RenderPlayerNum--;
            MSP_LOG_INFO << "[UninstallVideoRenderPlayer] cid(" << cid << ") MspVideoProjector has " << m_RenderPlayerNum << " VideoRenderPlayers.";
            return true;
        }
    }
    return false;
}

bool MspVideoProjector::IsCreateVideoChannelCid(int cid)
{
    if (cid == m_oriCid) {
        return true;
    } else {
        return false;
    }
}
