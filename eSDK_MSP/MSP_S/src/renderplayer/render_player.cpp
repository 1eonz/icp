#include "eSDK_Securec2.h"
#include <windowsx.h>
#include <string.h>
#include <thread>
#include <chrono>
#include "WsManager.h"
#include "StringUtil.h"
#include <boost/thread/locks.hpp>
#include <boost/chrono/chrono.hpp>
#include <boost/thread/thread_time.hpp>

#include "pushflowplayer.h"
#include "qtwindowplayer.h"
#include "render_player.h"
#include "common/log/logsrv.h"
#include "common/msp_common_def.h"
#include "util/RenderUtil.h"
#include "mediasdk/yuvframeBuffer.h"
#include "mediasdk/include/media_util.h"
#include "mediasdk/include/lpconfig.h"


extern bool ParseUserPath(std::string& savefile, std::string& savePath, std::string& basename);


/**************** class *********************/
//              VideoRenderPlayer

VideoRenderPlayer::VideoRenderPlayer(int type, int cid, long long userId, long long peerUserId)
    : m_iPlayerType(type)
    , m_resID(cid)
    , m_width(0)
    , m_height(0)
    , IsSetSnapShot(false)
    , m_bStopFlag(true)
    , m_UserId(userId)
    , m_PeerUserId(peerUserId)
    , m_bIsShowVideoConfLocalWindow(true)
	, m_bKeepRemoteVideoLastPic(true)
	, localCameraNeedShowFlag(true)
	, localCameraShowCount(0)
	, remoteCameraShowCount(0)
	, m_openfilter(1)
    , m_bSwitchWindow(false)
{
    MSP_LOG_ENTER << "m_iPlayerType = " << m_iPlayerType;
    memset(&m_snapShotYuvFrame, 0, sizeof(m_snapShotYuvFrame));
}

VideoRenderPlayer::~VideoRenderPlayer()
{
    MSP_LOG_ENTER << "m_iPlayerType = " << m_iPlayerType;
}

bool VideoRenderPlayer::getKeepRemoteVideoLastPic()
{
    return m_bKeepRemoteVideoLastPic;
}

void VideoRenderPlayer::setKeepRemoteVideoLastPic(bool bValue)
{
	m_bKeepRemoteVideoLastPic = bValue;
}

int VideoRenderPlayer::getResID()
{
    return m_resID;
}

void VideoRenderPlayer::setResID(int iResID)
{
    m_resID = iResID;
}

void VideoRenderPlayer::setBothSidesUserId(long long userId, long long peerUserId)
{
    m_PeerUserId = peerUserId;
    m_UserId = userId;
}

long long VideoRenderPlayer::getPeerUserId()
{
    return m_PeerUserId;
}

long long VideoRenderPlayer::getUserId()
{
    return m_UserId;
}

void VideoRenderPlayer::pausePlay()
{
    if (false == m_bStopFlag) {
        MSP_LOG_INFO << "[pausePlay] current status is playing, will stop now. cid:" << m_resID;
    }
    else {
        MSP_LOG_INFO << "[pausePlay] current status is stopping, will play now. cid:" << m_resID;
    }
    boost::mutex::scoped_lock guard(mutexOneFramePlay);
    m_bStopFlag = !m_bStopFlag;
}

void VideoRenderPlayer::switchWindow(bool bSwitchWindow)
{
    boost::mutex::scoped_lock guard(mutexOneFramePlay);
    m_bSwitchWindow = bSwitchWindow;
    MSP_LOG_INFO << "[switchWindow] cid:" << m_resID << ", switch to " << (m_bSwitchWindow ? "swapped" : "normal");
}

bool VideoRenderPlayer::BeforePlayYUVFrame(YuvFrame* frame, MSISDN64 physicalRid)
{
    if (NULL == frame || NULL == frame->planes[0] || NULL == frame->planes[1] || NULL == frame->planes[2])
    {
        return false;
    }
    if (frame->type == 0) {//Ô¶¶ËÊÓÆµÁ÷
        if (m_width != frame->w)
        {
            m_width = frame->w;
        }
        if (m_height != frame->h)
        {
            m_height = frame->h;
        }
    }
    boost::mutex::scoped_lock guard(mutexOneFramePlay);
    if (true == m_bStopFlag) {
        return false;
    }
    if (true == IsSetSnapShot) {
        m_snapShotYuvFrame.w = frame->w;
        m_snapShotYuvFrame.h = frame->h;
        m_snapShotYuvFrame.type = frame->type;
        m_snapShotYuvFrame.strides[0] = frame->strides[0];
        m_snapShotYuvFrame.strides[1] = frame->strides[1];
        m_snapShotYuvFrame.strides[2] = frame->strides[2];
        m_snapShotYuvFrame.strides[3] = frame->strides[3];

        int yuvYLen = frame->w * frame->h;
        int yuvULen = frame->w * frame->h / 4;
        int yuvVLen = frame->w * frame->h / 4;
        uint8_t* buf = new uint8_t[yuvYLen + yuvULen + yuvVLen];
        //y
        m_snapShotYuvFrame.planes[0] = buf;
        eSDK_MEMCPY(buf, yuvYLen, frame->planes[0], yuvYLen);
        buf += yuvYLen;
        //u
        m_snapShotYuvFrame.planes[1] = buf;
        eSDK_MEMCPY(buf, yuvULen, frame->planes[1], yuvULen);
        buf += yuvULen;
        //v
        m_snapShotYuvFrame.planes[2] = buf;
        eSDK_MEMCPY(buf, yuvVLen, frame->planes[2], yuvVLen);
        MSP_LOG_ENTER << "RenderYUVFrame copy YUVFrame to m_snapShotYuvFrame physicalRid:" << physicalRid << ", resID:" << m_resID << ", peerUserId:" << m_PeerUserId;
        IsSetSnapShot = false;
        snapShotSemaphora.post();
        return true;
    }
    bool bRet = PlayYUVFrame(frame, physicalRid);
    return bRet;
}

int VideoRenderPlayer::getPlayerType()
{ 
    return m_iPlayerType; 
}

void VideoRenderPlayer::setShowVideoConfLocalWindowFlag(bool bVal)
{
    m_bIsShowVideoConfLocalWindow = bVal;
}

int VideoRenderPlayer::snapshot(std::string& snapshotPath, std::string& snapshotFormat, int iOpcode)
{
    MSP_LOG_INFO << "VideoRenderPlayer::snapshot start!";
    std::string savepath("");
    std::string uiMilliSeconds = RenderUtil::GetTimeFormatyyyyMMddhhmmssddd();
    char baseNameBuf[1024] = { 0 };
    snprintf(baseNameBuf, 1022, "%lld_%s.%s", m_PeerUserId, uiMilliSeconds.c_str(), snapshotFormat.c_str());
    std::string baseSavefile(baseNameBuf);
    ParseUserPath(snapshotPath, savepath, baseSavefile);
    MSP_LOG_INFO << "VideoRenderPlayer::snapshot baseNameBuf:" << baseNameBuf << ", savepath:" << savepath;
    GetSnapshotPath(savepath);
    {
        boost::mutex::scoped_lock guard(mutexOneFramePlay);
        IsSetSnapShot = true;
    }
    snapShotSemaphora.wait();
    MSP_LOG_INFO << "VideoRenderPlayer::snapshot get snapshot picture";
    if (SnapShotOpt_SaveAfter == iOpcode) {
        return 0;
    }
    savepath.append("\\");
    savepath.append(baseSavefile);
    saveSnapshot(savepath, snapshotFormat);
    return 0;
}

int VideoRenderPlayer::saveSnapshot(std::string& snapshotPath, std::string& snapshotFormat)
{
    int iRet = -1;
    unsigned long format = eLTE_SNAPSHOT_BMP;
    if (!snapshotFormat.compare("jpg")) {
        format = eLTE_SNAPSHOT_JPG;
    }
    MSP_LOG_INFO << "VideoRenderPlayer::saveSnapshot snapshotPath:" << snapshotPath << ", lSnapshotFormat:" << format << ", m_snapShotYuvFrame:" << &m_snapShotYuvFrame;
    iRet = RenderUtil::SaveSnapshot(&m_snapShotYuvFrame, snapshotPath, format);
    return iRet;
}

std::string VideoRenderPlayer::GetSnapshotPath(std::string& path)
{
    wchar_t wCharDirBuf[512];
    if (path.empty()) {
        char tmpbuf[1024] = { 0 };
        char userIdBuf[1024] = { 0 };
        snprintf(userIdBuf, 1022, "%lld", m_UserId);
        if (!GetMspInstallPath(tmpbuf, sizeof(tmpbuf))) {
            path.append(std::string(tmpbuf));
            path.append(std::string("SnapShot"));
            CreateDirectoryA(path.c_str(), NULL);
            path.append(std::string("\\"));
            path.append(std::string(userIdBuf));
        }
    }
    if (!StringUtil::IsTextUTF8(path.c_str(), path.length())) {
        memset(wCharDirBuf, 0, sizeof(wCharDirBuf));
        path = string_To_UTF8(path);
    }
    CreateDirectoryA(path.c_str(), NULL);

    MSP_LOG_INFO << "GetSnapshotPath: " << path.c_str();
    return string_To_UTF8(path);
}

YuvFrame* VideoRenderPlayer::getSnapShotYuvFrame()
{
    return &m_snapShotYuvFrame;
}


/**************** class *********************/
//         VideoRenderPlayerManager

VideoRenderPlayerManager::VideoRenderPlayerManager()
{
    m_Cid2VideoRenderPlayerMap.clear();
}

VideoRenderPlayerManager::~VideoRenderPlayerManager()
{
    if (0 < m_Cid2VideoRenderPlayerMap.size()) {
        std::map<int, VideoRenderPlayer*>::iterator itMap = m_Cid2VideoRenderPlayerMap.begin();
        while (itMap != m_Cid2VideoRenderPlayerMap.end()) {
            VideoRenderPlayer* pVideoRenderPlayer = itMap->second;
            delete pVideoRenderPlayer;
            m_Cid2VideoRenderPlayerMap.erase(itMap++);
        }
    }
}

VideoRenderPlayer* VideoRenderPlayerManager::getVideoRenderPlayer(int cid)
{
    VideoRenderPlayer* pVideoRenderPlayer = NULL;
    std::map<int, VideoRenderPlayer*>::iterator itMap = m_Cid2VideoRenderPlayerMap.find(cid);
    if (itMap != m_Cid2VideoRenderPlayerMap.end()) {
        pVideoRenderPlayer = itMap->second;
    }
    return pVideoRenderPlayer;
}

bool VideoRenderPlayerManager::deleteVideoRenderPlayer(int cid)
{
    bool bRet = false;
    std::map<int, VideoRenderPlayer*>::iterator itMap = m_Cid2VideoRenderPlayerMap.find(cid);
    if (itMap != m_Cid2VideoRenderPlayerMap.end()) {
        VideoRenderPlayer* pVideoRenderPlayer = itMap->second;
        if (WINDOW_MODE_TYPE == pVideoRenderPlayer->getPlayerType()) {
            delete ((QtWindowRenderPlayer*)pVideoRenderPlayer);
        }
        else if (WSSFLOW_MODE_TYPE == pVideoRenderPlayer->getPlayerType()) {
            delete ((PushflowRenderPlayer*)pVideoRenderPlayer);
        }
        m_Cid2VideoRenderPlayerMap.erase(itMap);
        bRet = true;
    }
    return bRet;
}

bool VideoRenderPlayerManager::addVideoRenderPlayer(int cid, VideoRenderPlayer* pVideoRenderPlayer)
{
    std::map<int, VideoRenderPlayer*>::iterator itMap = m_Cid2VideoRenderPlayerMap.find(cid);
    if (itMap != m_Cid2VideoRenderPlayerMap.end()) {
        MSP_LOG_INFO << "[addVideoRenderPlayer] cid(" << cid << ") exist";
        return false;
    }
    std::pair<std::map<int, VideoRenderPlayer*>::iterator, bool> result = m_Cid2VideoRenderPlayerMap.insert(std::map<int, VideoRenderPlayer*>::value_type(cid, pVideoRenderPlayer));
    if (true != result.second) {
        MSP_LOG_INFO << "[addVideoRenderPlayer] insert failure, cid:" << cid;
        return false;
    }
    return true;
}

VideoRenderPlayer* VideoRenderPlayerManager::CreateVideoRenderPlayer(int type, int cid, long long userId, long long peerUserId)
{
    VideoRenderPlayer* pVideoRenderPlayer = NULL;
    switch (type) {
    case WINDOW_MODE_TYPE:
        pVideoRenderPlayer = new QtWindowRenderPlayer(type, cid, userId, peerUserId);
        break;
    case WSSFLOW_MODE_TYPE:
        pVideoRenderPlayer = new PushflowRenderPlayer(type, cid, userId, peerUserId);
        break;
    default:
        break;
    }
    if (NULL != pVideoRenderPlayer) {
        bool keepLastPic = (0 == strcmp(lp_config_get_string(get_cfg(), "video", "keep_remote_video_last_pic", "true"), "true"));
        pVideoRenderPlayer->setKeepRemoteVideoLastPic(keepLastPic);
    }
    return pVideoRenderPlayer;
}