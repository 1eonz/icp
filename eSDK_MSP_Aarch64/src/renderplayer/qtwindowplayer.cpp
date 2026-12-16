#include "eSDK_Securec2.h"
#include "msp_video_render.h"
#include <thread>
#include <chrono>
#include "WsManager.h"
#include "mediamanager.h"
#include <boost/thread/locks.hpp>
#include <boost/chrono/chrono.hpp>
#include <boost/thread/thread_time.hpp>
#include "qtwindowplayer.h"

#include "common/log/logsrv.h"
#include "common/msp_common_def.h"
#include "util/RenderUtil.h"
#include "mediasdk/yuvframeBuffer.h"
#include "mediasdk/include/media_util.h"


extern bool ParseUserPath(std::string& savefile, std::string& savePath, std::string& basename);

/**************** class *********************/
//              MspVideoDsp

MspVideoDsp::MspVideoDsp(HWND handle)
    : sdlWindow(NULL)
    , sdlRenderer(NULL)
    , sdlTexture(NULL)
    , attachTexture(NULL)
    , bkgdTexture(NULL)
    , bkgdImage(NULL)
    , winHandle(handle)
    , bNeedPostCloseMessage(false)
{
    MSP_LOG_ENTER << "winHandle = " << (int)winHandle;
    if (sdlWindow == NULL)
    {
        sdlWindow = SDL_CreateWindowFrom(winHandle);
        if (sdlWindow == NULL)
        {
            MSP_LOG_WARNING << "SDL: could not create window - exiting:" << SDL_GetError();
            return;
        }
        //int w, h;
        //SDL_GetWindowSize(sdlWindow, &w, &h);

        RECT wnd;
        GetWindowRect(winHandle, &wnd);
        dstRect.x = 0;
        dstRect.y = 0;
        dstRect.w = wnd.right - wnd.left;
        dstRect.h = wnd.bottom - wnd.top;
        SDL_SetWindowSize(sdlWindow, dstRect.w, dstRect.h);

    }

    if (sdlRenderer == NULL)
    {
        sdlRenderer = SDL_CreateRenderer(sdlWindow, -1, 0);
        if (NULL == sdlRenderer)
        {
            MSP_LOG_ERROR << "SDL: could not render - exiting:" << SDL_GetError();
            return;
        }
    }
    bkgdImage = SDL_LoadBMP("CameraBlack.BMP");
    if (bkgdImage == NULL)
    {
        MSP_LOG_ERROR << "Load BMP Failed";
        return;
    }
    bkgdTexture = SDL_CreateTextureFromSurface(sdlRenderer, bkgdImage);

    if (bkgdTexture == NULL)
    {
        SDL_FreeSurface(bkgdImage);
        bkgdImage = NULL;
        MSP_LOG_ERROR << "SDL_CreateTextureFromSurface Failed";
        return;
    }
    SDL_RenderCopy(sdlRenderer, bkgdTexture, NULL, NULL);
    SDL_RenderPresent(sdlRenderer);

    std::thread bkgdPresent([&]() {
        MSP_LOG_INFO << "Start new thread";
        while (sdlTexture == NULL && attachTexture == NULL)
        {

            boost::mutex::scoped_lock guard(mutexDsp);
            RECT wnd;
            GetWindowRect(winHandle, &wnd);
            int w = wnd.right - wnd.left;
            int h = wnd.bottom - wnd.top;
            if (w != dstRect.w || h != dstRect.h)
            {
                MSP_LOG_INFO << "width or height is changed, flush background";
                dstRect.w = w;
                dstRect.h = h;
                SDL_SetWindowSize(sdlWindow, dstRect.w, dstRect.h);

                SDL_RenderSetViewport(sdlRenderer, &dstRect);
                SDL_DestroyTexture(bkgdTexture);
                bkgdTexture = SDL_CreateTextureFromSurface(sdlRenderer, bkgdImage);
                SDL_RenderCopy(sdlRenderer, bkgdTexture, NULL, NULL);
                SDL_RenderPresent(sdlRenderer);
            }
            boost::chrono::system_clock::time_point time_limit = boost::chrono::system_clock::now() + boost::chrono::milliseconds(50);
            if (bkgdCond.wait_until(guard, time_limit) == boost::cv_status::no_timeout)
            {
                MSP_LOG_INFO << "background thread exit!";
                break;
            }
        }
    });
    bkgdPresent.detach();
}

MspVideoDsp::~MspVideoDsp()
{
    MSP_LOG_ENTER;
    boost::mutex::scoped_lock guard(mutexDsp);
    bkgdCond.notify_all();
    if (NULL != sdlRenderer)
    {
        SDL_RenderClear(sdlRenderer);
    }
    if (NULL != sdlTexture)
    {
        SDL_DestroyTexture(sdlTexture);
    }
    if (NULL != attachTexture)
    {
        SDL_DestroyTexture(attachTexture);
    }
    if (NULL != bkgdImage)
    {
        SDL_FreeSurface(bkgdImage);
    }
    if (NULL != bkgdTexture)
    {
        SDL_DestroyTexture(attachTexture);
    }
    if (NULL != sdlRenderer)
    {
        SDL_DestroyRenderer(sdlRenderer);
    }
    if (sdlWindow != NULL)
    {
        SDL_DestroyWindow(sdlWindow);
    }
    if (winHandle != NULL)
    {
        if (true == bNeedPostCloseMessage) {
            MSP_LOG_INFO << "WM_DESTROY winHandle:" << winHandle;
            PostMessage(winHandle, WM_DESTROY, NULL, NULL);
        }
        else {
            MSP_LOG_INFO << "not WM_DESTROY, last ShowWindow winHandle:" << winHandle;
            ShowWindow(winHandle, 1);
        }
    }
    MSP_LOG_EXIT;
}

void MspVideoDsp::AdjustOutRect(SDL_Rect& srcRect, SDL_Rect& dstRect, SDL_Rect& outRect)
{
    if (srcRect.w == 0 || srcRect.h == 0)
    {
        return;
    }
    double xr = (double)dstRect.w / (double)srcRect.w;
    double yr = (double)dstRect.h / (double)srcRect.h;
    if (xr > yr)
    {
        outRect.x = int(abs(dstRect.w - srcRect.w * yr) / 2);
        outRect.y = 0;
        outRect.w = int(srcRect.w * yr);
        outRect.h = dstRect.h;
    }
    else
    {
        outRect.x = 0;
        outRect.y = int(abs(dstRect.h - srcRect.h * xr) / 2);
        outRect.w = dstRect.w;
        outRect.h = int(srcRect.h * xr);
    }
}

void MspVideoDsp::AdjustAttachRect()
{
    if (localRect.w == 0 || localRect.h == 0)
    {
        return;
    }
    double xr = (double)dstRect.w / (double)localRect.w;
    double yr = (double)dstRect.h / (double)localRect.h;
    double r;

    if (xr > yr)
    {
        attachRect.h = dstRect.h / 4;
        r = (double)attachRect.h / (double)localRect.h;
        attachRect.w = int(localRect.w * r);
    }
    else
    {
        attachRect.w = dstRect.w / 4;
        r = (double)attachRect.w / (double)localRect.w;
        attachRect.h = int(localRect.h * r);
    }
    if (outRect.x != 0 || outRect.y != 0)
    {
        int resW = outRect.x == 0 ? dstRect.w : outRect.x;
        int resH = outRect.y == 0 ? dstRect.h : outRect.y;

        if (resW > attachRect.w && resH > attachRect.h)
        {
            xr = (double)resW / (double)attachRect.w;
            yr = (double)resH / (double)attachRect.h;
            if (xr > yr)
            {
                attachRect.w = int(yr * attachRect.w);
                attachRect.h = resH;
            }
            else
            {
                attachRect.w = resW;
                attachRect.h = int(xr * attachRect.h);
            }
        }
    }
    attachRect.x = dstRect.w - attachRect.w;
    attachRect.y = dstRect.h - attachRect.h;

}

void MspVideoDsp::GetOutDspPosition(SDL_Rect& DspRect) {
    RECT wnd;
    GetWindowRect(winHandle, &wnd);
    int w = wnd.right - wnd.left;
    int h = wnd.bottom - wnd.top;
    DspRect.w = w;
    DspRect.h = h;
    DspRect.x = w;
    DspRect.y = h;
}

void MspVideoDsp::ResReset()
{
    MSP_LOG_ENTER;

    if (NULL != sdlRenderer)
    {
        SDL_RenderClear(sdlRenderer);
    }
    if (NULL != sdlTexture)
    {
        SDL_DestroyTexture(sdlTexture);
        sdlTexture = NULL;
    }
    if (attachTexture != NULL)
    {
        SDL_DestroyTexture(attachTexture);
        attachTexture = NULL;
    }
    if (bkgdTexture != NULL)
    {
        SDL_DestroyTexture(bkgdTexture);
        bkgdTexture = NULL;
    }
    if (NULL != sdlRenderer)
    {
        SDL_DestroyRenderer(sdlRenderer);
        sdlRenderer = NULL;
    }
    sdlRenderer = SDL_CreateRenderer(sdlWindow, -1, 0);
    if (NULL != sdlRenderer)
    {
        if (bkgdImage != NULL)
        {
            bkgdTexture = SDL_CreateTextureFromSurface(sdlRenderer, bkgdImage);
        }
    }
}

void MspVideoDsp::DestoryAttachTexture()
{
    MSP_LOG_ENTER;
    if (attachTexture != NULL)
    {
        SDL_DestroyTexture(attachTexture);
        attachTexture = NULL;
    }
    if (NULL != sdlRenderer) {
        SDL_RenderClear(sdlRenderer);
    }
    if (NULL != sdlRenderer) {
        SDL_DestroyRenderer(sdlRenderer);
        sdlRenderer = NULL;
    }
    MSP_LOG_EXIT;
}

void MspVideoDsp::UpdateDstRect()
{
    RECT wnd;
    GetWindowRect(winHandle, &wnd);
    int w = wnd.right - wnd.left;
    int h = wnd.bottom - wnd.top;
    if (w != dstRect.w || h != dstRect.h)
    {
        dstRect.w = w;
        dstRect.h = h;
        SDL_SetWindowSize(sdlWindow, dstRect.w, dstRect.h);
        SDL_RenderSetViewport(sdlRenderer, &dstRect);
        SDL_RenderClear(sdlRenderer);
        AdjustOutRect(remoteRect, dstRect, outRect);
        if (NULL != attachTexture)
        {
            AdjustAttachRect();
        }
    }
}

void MspVideoDsp::PlayVideoStreamAttach(const YuvFrame* frame)
{
    MSP_LOG_ENTER;
    boost::mutex::scoped_lock guard(mutexDsp);
    if (sdlWindow == NULL)
    {
        sdlWindow = SDL_CreateWindowFrom(winHandle);
        if (sdlWindow == NULL)
        {
            MSP_LOG_ERROR << "SDL: could not create window - exiting:" << SDL_GetError();
            return;
        }

        int w, h;
        SDL_GetWindowSize(sdlWindow, &w, &h);
        dstRect.x = 0;
        dstRect.y = 0;
        dstRect.w = w;
        dstRect.h = h;
    }

    if (sdlRenderer == NULL)
    {
        sdlRenderer = SDL_CreateRenderer(sdlWindow, -1, 0);
        if (NULL == sdlRenderer)
        {
            MSP_LOG_ERROR << "SDL: could not render - exiting:" << SDL_GetError();
            return;
        }
    }
    if (NULL == attachTexture)
    {
        bkgdCond.notify_all();
        attachTexture = SDL_CreateTexture(sdlRenderer, SDL_PIXELFORMAT_IYUV, SDL_TEXTUREACCESS_STREAMING, frame->w, frame->h);
        if (NULL == attachTexture)
        {
            MSP_LOG_ERROR << "SDL: could not create sdlTexture - exiting:" << SDL_GetError();
            return;
        }
        localRect.h = frame->h;
        localRect.w = frame->w;
        localRect.x = 0;
        localRect.y = 0;
        AdjustAttachRect();
    }
    else
    {
        if (localRect.h != frame->h || localRect.w != frame->w)
        {
            MSP_LOG_WARNING << "PlayVideoStreamAttach frame size changed!";
            SDL_DestroyTexture(attachTexture);
            attachTexture = NULL;
            return;
        }

        if (MSP_SUCCESS != SDL_UpdateYUVTexture(attachTexture, &localRect, frame->planes[0], frame->strides[0], frame->planes[1], frame->strides[1], frame->planes[2], frame->strides[2]))
        {
            MSP_LOG_ERROR << "SDL_UpdateYUVTexture failed, error is " << SDL_GetError();
            return;
        }
    }
    UpdateDstRect();

    if (bkgdTexture != NULL && sdlTexture == NULL)
    {
        SDL_RenderCopy(sdlRenderer, bkgdTexture, NULL, NULL);
    }

    if (MSP_SUCCESS != SDL_RenderCopy(sdlRenderer, attachTexture, &localRect, &attachRect))
    {
        MSP_LOG_ERROR << "SDL_RenderCopy failed, error is %s " << SDL_GetError();
        ResReset();
        return;
    }
    SDL_RenderPresent(sdlRenderer);
}

void MspVideoDsp::PlayVideoStream(const YuvFrame* frame)
{
    boost::mutex::scoped_lock guard(mutexDsp);
    if (sdlWindow == NULL)
    {
        sdlWindow = SDL_CreateWindowFrom(winHandle);
        if (sdlWindow == NULL)
        {
            MSP_LOG_ERROR << "SDL: could not create window - exiting:" << SDL_GetError();
            return;
        }
        RECT wnd;
        GetWindowRect(winHandle, &wnd);
        dstRect.x = 0;
        dstRect.y = 0;
        dstRect.w = wnd.right - wnd.left;
        dstRect.h = wnd.bottom - wnd.top;
        SDL_SetWindowSize(sdlWindow, dstRect.w, dstRect.h);
    }

    if (sdlRenderer == NULL)
    {
        sdlRenderer = SDL_CreateRenderer(sdlWindow, -1, 0);
        if (NULL == sdlRenderer)
        {
            MSP_LOG_ERROR << "SDL: could not render - exiting:" << SDL_GetError();
            return;
        }
    }
    if (NULL == sdlTexture)
    {
        bkgdCond.notify_all();
        sdlTexture = SDL_CreateTexture(sdlRenderer, SDL_PIXELFORMAT_IYUV, SDL_TEXTUREACCESS_STREAMING, frame->w, frame->h);
        if (NULL == sdlTexture)
        {
            MSP_LOG_ERROR << "SDL: could not create sdlTexture - exiting:" << SDL_GetError();
            return;
        }

        remoteRect.h = frame->h;
        remoteRect.w = frame->w;
        remoteRect.x = 0;
        remoteRect.y = 0;
        outRect.x = outRect.y = 0;
        AdjustOutRect(remoteRect, dstRect, outRect);

        SDL_SetWindowSize(sdlWindow, dstRect.w, dstRect.h);
        SDL_RenderSetViewport(sdlRenderer, &dstRect);
        if (attachTexture != NULL)
        {
            AdjustAttachRect();
        }
    }
    else
    {
        if (remoteRect.h != frame->h || remoteRect.w != frame->w)
        {
            MSP_LOG_WARNING << "PlayVideoStream frame size changed!";
            SDL_DestroyTexture(sdlTexture);
            sdlTexture = NULL;
            return;
        }

        if (MSP_SUCCESS != SDL_UpdateYUVTexture(sdlTexture, &remoteRect, frame->planes[0], frame->strides[0], frame->planes[1], frame->strides[1], frame->planes[2], frame->strides[2]))
        {
            MSP_LOG_ERROR << "SDL_UpdateYUVTexture failed, error is " << SDL_GetError();
            return;
        }
    }
    UpdateDstRect();


    if (MSP_SUCCESS != SDL_RenderCopy(sdlRenderer, sdlTexture, NULL, &outRect))
    {
        MSP_LOG_ERROR << "SDL_RenderCopy failed, error is  " << SDL_GetError();
        ResReset();
        return;
    }

    if (attachTexture != NULL)
    {
        SDL_RenderCopy(sdlRenderer, attachTexture, NULL, &attachRect);
    }
    SDL_RenderPresent(sdlRenderer);
}

HWND MspVideoDsp::GetwinHandle()
{
    return winHandle;
}

void MspVideoDsp::SetIsNeedPostCloseMessage(bool bValue)
{
    bNeedPostCloseMessage = bValue;
}


/**************** class *********************/
//           QtWindowRenderPlayer

QtWindowRenderPlayer::QtWindowRenderPlayer(int type, int cid, long long userId, long long peerUserId)
    : VideoRenderPlayer(type, cid, userId, peerUserId)
    , videoDsp(NULL)
    , zoomInRegion_x(0)
    , zoomInRegion_y(0)
    , zoomInRegion_width(0)
    , zoomInRegion_height(0)
    , IsStartRegionZoomIn(false)
    , m_bFlushVideoWindow(true)
    , pzoomInRegionYuvFrameBuf(NULL)
{
    MSP_LOG_ENTER;
    m_pYuvFrameBuf = new yuvFrameBuf();
}

QtWindowRenderPlayer::~QtWindowRenderPlayer()
{
    boost::mutex::scoped_lock guard(mutexOneFramePlay);
    MSP_LOG_INFO << "[~QtWindowRenderPlayer] cid:" << m_resID;
    DeletePlayDrive();
    if (NULL != m_pYuvFrameBuf) {
        delete m_pYuvFrameBuf;
        m_pYuvFrameBuf = NULL;
    }
}

void QtWindowRenderPlayer::startPlay()
{
    boost::mutex::scoped_lock guard(mutexOneFramePlay);
    m_bStopFlag = false;
}

void QtWindowRenderPlayer::stopPlay()
{
    MSP_LOG_INFO << "[QtWindowRenderPlayer] stopPlay cid:" << m_resID;
    boost::mutex::scoped_lock guard(mutexOneFramePlay);
    m_bStopFlag = true;
}

void QtWindowRenderPlayer::endPlay()
{
    MSP_LOG_INFO << "[QtWindowRenderPlayer] endPlay cid:" << m_resID;
    boost::mutex::scoped_lock guard(mutexOneFramePlay);
    m_bStopFlag = true;
}

bool QtWindowRenderPlayer::PlayYUVFrame(YuvFrame* frame, MSISDN64 physicalRid)
{
    if (NULL == videoDsp)
    {
        return false;
    }

    try {
        if (frame->type == 1)//本机摄像头视频流
        {
            if (!m_bIsShowVideoConfLocalWindow) {
                return true;
            }
            if (m_bSwitchWindow) {// 已切换：本地画面显示在主窗口
                videoDsp->PlayVideoStream(frame);
            }
            else {
                videoDsp->PlayVideoStreamAttach(frame);
            }
        }
        else
        {
            if (IsStartRegionZoomIn) {// 启动区域放大功能
                StartZoomInRegion(frame);
            }
            if (m_bFlushVideoWindow == true) {
                m_bFlushVideoWindow = false;
                videoDsp->ResReset();
            }
            if (m_bSwitchWindow) {// 已切换：远端画面显示在角标窗口
                videoDsp->PlayVideoStreamAttach(frame);
            }
            else {
                videoDsp->PlayVideoStream(frame);
            }
        }

    }
    catch (...) {
        MSP_LOG_ERROR << "QtWindowRenderPlayer PlayYUVFrame failed.";
    }

    return true;
}

void QtWindowRenderPlayer::StartZoomInRegion(YuvFrame* frame)
{
    int rgblen = frame->w * frame->h * 3 + frame->w + sizeof(m_pYuvFrameBuf->m_bfPixmap) + sizeof(m_pYuvFrameBuf->m_biPixmap);
    //申请缓存, 存储视频帧数据
    ImageWrapper* wrapper = m_pYuvFrameBuf->alloc_picbuf(rgblen);
    if (wrapper == NULL)
    {
        MSP_LOG_INFO << "[RenderYUVFrame] RegionZoomIn produce picbuf fail, m_pYuvFrameBuf is full, cid:" << m_resID << ", rgblen:" << rgblen;
        return;
    }
    wrapper->done = false;//！！！防止消费者提前画图
    wrapper->w = frame->w;
    wrapper->h = frame->h;
    m_pYuvFrameBuf->SetPixmapBMPSizeInfo(wrapper->w, wrapper->h);
    eSDK_SAFE_MEMMOVE_S(wrapper->_rawdata, rgblen, &(m_pYuvFrameBuf->m_bfPixmap), sizeof(m_pYuvFrameBuf->m_bfPixmap));
    eSDK_SAFE_MEMMOVE_S(wrapper->_rawdata + sizeof(m_pYuvFrameBuf->m_bfPixmap), rgblen - sizeof(m_pYuvFrameBuf->m_bfPixmap), &(m_pYuvFrameBuf->m_biPixmap), sizeof(m_pYuvFrameBuf->m_biPixmap));
    //原视频画面数据从YUV转换为RGB
    RenderUtil::ReverseConvertYUV420ToRGB(frame, wrapper->_rawdata + m_pYuvFrameBuf->m_bfPixmap.bfOffBits);

    wrapper->done = true;   //！！！通知消费者可以画了
    wrapper->m_bImageValidFlag = true;
    m_pYuvFrameBuf->stat_produced++;
    //截取原始视频画面中选中的区域（待放大区域），更新原始画面为截取区域画面，PlayVideoStream会拉伸截取画面到视频窗口。
    CutBandYUV(frame);
}

void QtWindowRenderPlayer::getPicSize(int &width, int &height)
{
	width = m_width;
    height = m_height;
}

void QtWindowRenderPlayer::SetRegionZoomInStart(bool value)
{
	this->IsStartRegionZoomIn = value;
    m_bFlushVideoWindow = true;
}

void QtWindowRenderPlayer::CreatePlayDrive(HWND winHandle, bool isShowLocalImage)
{
    videoDsp = new MspVideoDsp(winHandle);
    m_bIsShowVideoConfLocalWindow = isShowLocalImage;
}

void QtWindowRenderPlayer::DeletePlayDrive()
{
    if (NULL != videoDsp) {
        MSP_LOG_INFO << "Delete PlayDrive cid:" << m_resID;
        delete videoDsp;
    }
}

void QtWindowRenderPlayer::setZoomInRegion(float  xPer, float  yPer, float widthPer, float heightPer)
{
    int new_x = (int)(xPer * m_width);
    int new_y = (int)(yPer * m_height);
    int new_width = (int)(widthPer * m_width);
	int new_height = (int)(heightPer * m_height);
	int iRemainder = new_x % 4;
    zoomInRegion_x = new_x + 16 - iRemainder;
	iRemainder = new_y % 4;
	zoomInRegion_y = new_y - iRemainder;
	iRemainder = new_width % 4;
	zoomInRegion_width = new_width + 8 - iRemainder;
	iRemainder = new_height % 4;
	zoomInRegion_height = new_height + 8 - iRemainder;
    MSP_LOG_INFO << "QtWindowRenderPlayer::setZoomInRegion x:" << zoomInRegion_x << ", y:" << zoomInRegion_y << ", width:" << zoomInRegion_width << ", height:" << zoomInRegion_height << ", m_width:" << m_width << ", m_height:" << m_height << ", new_x:" << new_x << ", new_y:" << new_y << ", new_width:" << new_width << ", new_height:" << new_height;
}

int  QtWindowRenderPlayer::CutBandYUV(YuvFrame* frame)
{
    uint8_t* pInBuf = frame->planes[0];
    uint32_t width = frame->w;
    uint32_t height = frame->h;
	if (NULL == frame->planes[0] || NULL == frame->planes[1] || NULL == frame->planes[2] || 0 == width || 0 == height)
		return  -1;

	int  length = zoomInRegion_width * zoomInRegion_height * 3 / 2;
    if (pzoomInRegionYuvFrameBuf) {
        free(pzoomInRegionYuvFrameBuf);
    }

	pzoomInRegionYuvFrameBuf = (uint8_t*)malloc(length);
	if (NULL == pzoomInRegionYuvFrameBuf)
	{
		MSP_LOG_WARNING << "malloc new size memory failed! size=" << length;
		return  -1;
	}
	memset(pzoomInRegionYuvFrameBuf, 0, length);

	uint8_t* pUBuf = pzoomInRegionYuvFrameBuf + zoomInRegion_width * zoomInRegion_height;
	uint8_t* pVBuf = pzoomInRegionYuvFrameBuf + zoomInRegion_width * zoomInRegion_height * 5 / 4;

    int offset = 0;
	//y component
	for (int row = zoomInRegion_y; row < zoomInRegion_y + zoomInRegion_height; ++row)
	{
		int yOffset = row * width + zoomInRegion_x;
		memcpy(pzoomInRegionYuvFrameBuf + offset, frame->planes[0] + yOffset, zoomInRegion_width);
		offset += zoomInRegion_width;
	}
    
    offset = 0;
	//u component
	for (int row = zoomInRegion_y; row < zoomInRegion_y + zoomInRegion_height; row += 2)
	{
		int uOffset = row * width / 4 + zoomInRegion_x / 2;
		memcpy(pUBuf + offset, frame->planes[1] + uOffset, zoomInRegion_width / 2);
		offset += zoomInRegion_width / 2;
	}

	offset = 0;
	//v component
	for (int row = zoomInRegion_y; row < zoomInRegion_y + zoomInRegion_height; row += 2)
	{
		int vOffset = row * width / 4 + zoomInRegion_x / 2;
		memcpy(pVBuf + offset, frame->planes[2] + vOffset, zoomInRegion_width / 2);
		offset += zoomInRegion_width / 2;
	}

	static int aaa = 0;
	aaa %= 100;
	if (aaa++ == 0) {
		MSP_LOG_INFO << "w:" << frame->w << ", h:" << frame->h << ", strides[0]:" << frame->strides[0] << ", strides[1]:" << frame->strides[1] << ", strides[2]:" << frame->strides[2] << ", strides[3]:" << frame->strides[3] << ", zoomInRegion_width:" << zoomInRegion_width << ", zoomInRegion_height:" << zoomInRegion_height;
	}
	frame->w = zoomInRegion_width;
	frame->h = zoomInRegion_height;
	frame->planes[0] = pzoomInRegionYuvFrameBuf;
	frame->planes[1] = pUBuf;
	frame->planes[2] = pVBuf;
	frame->strides[0] = zoomInRegion_width;
	frame->strides[1] = zoomInRegion_width/2;
	frame->strides[2] = zoomInRegion_width/2;
	return  0;
}

yuvFrameBuf* QtWindowRenderPlayer::getYuvFrameBufPtr()
{
    return m_pYuvFrameBuf;
}
