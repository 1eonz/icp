#include "eSDK_Securec2.h"
#include "msp_video_render.h"
#include <windowsx.h>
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
#include "libyuv.h"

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
	, iLCameraPicW(16)
	, iLCameraPicH(9)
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
        dstAttachRect.x = 0;
        dstAttachRect.y = 0;
        dstAttachRect.w = dstRect.w;
        dstAttachRect.h = dstRect.h;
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
                dstAttachRect.w = w;
                dstAttachRect.h = h;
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
        SDL_DestroyTexture(bkgdTexture);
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

void MspVideoDsp::AdjustOutRect(SDL_Rect& srcRect, SDL_Rect& dstRect, SDL_Rect& out2Rect)
{
    if (srcRect.w == 0 || srcRect.h == 0)
    {
        return;
    }
    SDL_Rect oldRect = out2Rect;   // snapshot for outRect change detection
    double xr = (double)dstRect.w / (double)srcRect.w;
    double yr = (double)dstRect.h / (double)srcRect.h;
    if (xr > yr)
    {
        out2Rect.x = int(abs(dstRect.w - srcRect.w * yr) / 2);
        out2Rect.y = 0;
        out2Rect.w = int(srcRect.w * yr);
        out2Rect.h = dstRect.h;
    }
    else
    {
        out2Rect.x = 0;
        out2Rect.y = int(abs(dstRect.h - srcRect.h * xr) / 2);
        out2Rect.w = dstRect.w;
        out2Rect.h = int(srcRect.h * xr);
    }
    if (oldRect.x != out2Rect.x || oldRect.y != out2Rect.y || oldRect.w != out2Rect.w || oldRect.h != out2Rect.h)
    {
        MSP_LOG_INFO << "[AdjustOutRect] outRect changed, src(w=" << srcRect.w << ", h=" << srcRect.h
            << "), dst(w=" << dstRect.w << ", h=" << dstRect.h
            << "), old(x=" << oldRect.x << ", y=" << oldRect.y << ", w=" << oldRect.w << ", h=" << oldRect.h
            << ") -> new(x=" << out2Rect.x << ", y=" << out2Rect.y << ", w=" << out2Rect.w << ", h=" << out2Rect.h << ")";
    }
}

void MspVideoDsp::AdjustCornerRect(const SDL_Rect& srcRect, const SDL_Rect& outMainRect, SDL_Rect& cornerRect)
{
	if (srcRect.w == 0 || srcRect.h == 0)
	{
		return;
	}
	double xr = (double)dstRect.w / (double)srcRect.w;
	double yr = (double)dstRect.h / (double)srcRect.h;
	double r;
	int tmpW = 0;

	if (xr > yr)
	{
		cornerRect.h = dstRect.h / 4;
		r = (double)cornerRect.h / (double)srcRect.h;
		cornerRect.w = int(srcRect.w * r);
		tmpW = int((double)iLCameraPicW / (double)iLCameraPicH * (double)cornerRect.h);
		if (cornerRect.w > tmpW) {
			cornerRect.w = tmpW;
		} else {
			cornerRect.h = int((double)iLCameraPicH / (double)iLCameraPicW * (double)cornerRect.w);
		}
	}
	else
	{
		cornerRect.w = dstRect.w / 4;
		r = (double)cornerRect.w / (double)srcRect.w;
		cornerRect.h = int(srcRect.h * r);
		tmpW = int((double)iLCameraPicW / (double)iLCameraPicH * (double)cornerRect.h);
		if (cornerRect.w > tmpW) {
			cornerRect.w = tmpW;
		} else {
			cornerRect.h = int((double)iLCameraPicH / (double)iLCameraPicW * (double)cornerRect.w);
		}
	}
	// 主画面存在黑边时，将角落小窗压缩进黑边区域内，避免遮挡主画面
	if (outMainRect.x != 0 || outMainRect.y != 0)
	{
		int resW = outMainRect.x == 0 ? dstRect.w : outMainRect.x;
		int resH = outMainRect.y == 0 ? dstRect.h : outMainRect.y;

		if (resW > cornerRect.w && resH > cornerRect.h)
		{
			xr = (double)resW / (double)cornerRect.w;
			yr = (double)resH / (double)cornerRect.h;
			if (xr > yr)
			{
				cornerRect.w = int(yr * cornerRect.w);
				cornerRect.h = resH;
			}
			else
			{
				cornerRect.w = resW;
				cornerRect.h = int(xr * cornerRect.h);
			}
		}
	}
	cornerRect.x = dstRect.w - cornerRect.w;
	cornerRect.y = dstRect.h - cornerRect.h;
}

// 统一重算对端/本地两个画面的输出区域（仅在帧尺寸、窗口尺寸、切换状态变化时调用）：
// 帧路由固定——对端画面永远由 sdlTexture 渲染、本地画面永远由 attachTexture 渲染，
// 画面切换仅交换两者的输出区域，避免纹理尺寸语义互相污染。
// outRect 始终表示对端画面的输出区域；outAttachRect 始终表示本地画面的输出区域。
void MspVideoDsp::UpdateOutRects()
{
	if (!m_bSwitchWindow)
	{
		// 未切换：对端=主画面（按 dstRect 计算），本地=右下角小窗（锚定于对端主画面区域内）
		AdjustOutRect(remoteRect, dstRect, outRect);
		AdjustCornerRect(localRect, outRect, outAttachRect);
	}
	else
	{
		// 已切换：本地=主画面（按 dstAttachRect 计算），对端=右下角小窗
		AdjustOutRect(localRect, dstAttachRect, outAttachRect);
		AdjustCornerRect(remoteRect, outAttachRect, outRect);
	}
}

void MspVideoDsp::SetSwitchWindow(bool bSwitchWindow)
{
	boost::mutex::scoped_lock guard(mutexDsp);
	if (m_bSwitchWindow != bSwitchWindow)
	{
		m_bSwitchWindow = bSwitchWindow;
		UpdateOutRects();
		MSP_LOG_INFO << "[SetSwitchWindow] switch=" << (m_bSwitchWindow ? 1 : 0)
			<< ", outRect(x=" << outRect.x << ", y=" << outRect.y << ", w=" << outRect.w << ", h=" << outRect.h << ")"
			<< ", outAttachRect(x=" << outAttachRect.x << ", y=" << outAttachRect.y << ", w=" << outAttachRect.w << ", h=" << outAttachRect.h << ")";
	}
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
        dstAttachRect.w = w;
        dstAttachRect.h = h;
        SDL_SetWindowSize(sdlWindow, dstRect.w, dstRect.h);
        SDL_RenderSetViewport(sdlRenderer, &dstRect);
        SDL_RenderClear(sdlRenderer);
        // 窗口尺寸变化时统一重算对端/本地两个画面的输出区域
        UpdateOutRects();
    }
}

void MspVideoDsp::ClearSdlRender()
{
	SDL_RenderClear(sdlRenderer);
}

void MspVideoDsp::PlayVideoStreamAttach(const YuvFrame* frame)
{
    boost::mutex::scoped_lock guard(mutexDsp);
	if (iLCameraPicW != frame->w || iLCameraPicH != frame->h) {
		MSP_LOG_INFO << "PlayVideoStreamAttach w:" << frame->w << ", h:" << frame->h;
		iLCameraPicW = frame->w;
		iLCameraPicH = frame->h;
	}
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
        dstAttachRect.x = 0;
        dstAttachRect.y = 0;
        dstAttachRect.w = w;
        dstAttachRect.h = h;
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
        // 帧尺寸变化时立即销毁纹理并在本帧内重建，避免丢帧与渲染未初始化的纹理内容
    if (NULL != attachTexture && (localRect.h != frame->h || localRect.w != frame->w))
    {
        MSP_LOG_WARNING << "PlayVideoStreamAttach frame size changed!";
        SDL_DestroyTexture(attachTexture);
        attachTexture = NULL;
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
        // 本地帧尺寸变化，统一重算两个画面的输出区域
        UpdateOutRects();

        // 新建纹理后立即上传本帧数据，确保首次渲染即为真实画面（纹理完整初始化，避免花屏/错位）
        if (MSP_SUCCESS != SDL_UpdateYUVTexture(attachTexture, &localRect, frame->planes[0], frame->strides[0], frame->planes[1], frame->strides[1], frame->planes[2], frame->strides[2]))
        {
            MSP_LOG_ERROR << "SDL_UpdateYUVTexture failed, error is " << SDL_GetError();
            return;
        }
    }
    else
    {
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

    if (MSP_SUCCESS != SDL_RenderCopy(sdlRenderer, attachTexture, &localRect, &outAttachRect))
    {
        MSP_LOG_ERROR << "SDL_RenderCopy failed, error is %s " << SDL_GetError();
        ResReset();
        return;
    }
    // 已切换时本地为主画面，需同步补画对端角落小窗，避免被本地主画面覆盖后消失
    if (m_bSwitchWindow && NULL != sdlTexture)
    {
        SDL_RenderCopy(sdlRenderer, sdlTexture, NULL, &outRect);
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
        dstAttachRect.x = 0;
        dstAttachRect.y = 0;
        dstAttachRect.w = dstRect.w;
        dstAttachRect.h = dstRect.h;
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
        // 帧尺寸变化时立即销毁纹理并在本帧内重建，避免丢帧与渲染未初始化的纹理内容
    if (NULL != sdlTexture && (remoteRect.h != frame->h || remoteRect.w != frame->w))
    {
        MSP_LOG_WARNING << "[PlayVideoStream] frame size changed, remotePic.w=" << remoteRect.w << ", remotePic.h=" << remoteRect.h;
        SDL_DestroyTexture(sdlTexture);
        sdlTexture = NULL;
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
        // 对端帧尺寸变化，统一重算两个画面的输出区域（含本地角落小窗）
        UpdateOutRects();

        SDL_SetWindowSize(sdlWindow, dstRect.w, dstRect.h);
        SDL_RenderSetViewport(sdlRenderer, &dstRect);

        // 新建纹理后立即上传本帧数据，确保首次渲染即为真实画面（纹理完整初始化，避免花屏/错位）
        if (MSP_SUCCESS != SDL_UpdateYUVTexture(sdlTexture, &remoteRect, frame->planes[0], frame->strides[0], frame->planes[1], frame->strides[1], frame->planes[2], frame->strides[2]))
        {
            MSP_LOG_ERROR << "SDL_UpdateYUVTexture failed, error is " << SDL_GetError();
            return;
        }
    }
    else
    {
        if (MSP_SUCCESS != SDL_UpdateYUVTexture(sdlTexture, &remoteRect, frame->planes[0], frame->strides[0], frame->planes[1], frame->strides[1], frame->planes[2], frame->strides[2]))
        {
            MSP_LOG_ERROR << "SDL_UpdateYUVTexture failed, error is " << SDL_GetError();
            return;
        }
        // outRect 已在帧尺寸/窗口尺寸/切换状态变化时统一重算（见 UpdateOutRects），无需每帧重复计算
    }
    UpdateDstRect();

	SDL_RenderClear(sdlRenderer);
    if (!m_bSwitchWindow)
    {
        // 未切换：对端为主画面，本地为右下角小窗，先画主画面再画小窗
        if (MSP_SUCCESS != SDL_RenderCopy(sdlRenderer, sdlTexture, NULL, &outRect))
        {
            MSP_LOG_ERROR << "SDL_RenderCopy failed, error is  " << SDL_GetError();
            ResReset();
            return;
        }
        if (attachTexture != NULL)
        {
            SDL_RenderCopy(sdlRenderer, attachTexture, NULL, &outAttachRect);
        }
    }
    else
    {
        // 已切换：本地为主画面，对端为右下角小窗，先画主画面再画小窗
        if (attachTexture != NULL)
        {
            if (MSP_SUCCESS != SDL_RenderCopy(sdlRenderer, attachTexture, NULL, &outAttachRect))
            {
                MSP_LOG_ERROR << "SDL_RenderCopy failed, error is  " << SDL_GetError();
                ResReset();
                return;
            }
        }
        if (MSP_SUCCESS != SDL_RenderCopy(sdlRenderer, sdlTexture, NULL, &outRect))
        {
            MSP_LOG_ERROR << "SDL_RenderCopy failed, error is  " << SDL_GetError();
            ResReset();
            return;
        }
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
    , bFirstRemoteVideo(true)
    , bFirstLocalVideo(true)
    , m_pLibYuvBuf(NULL)
    , m_pZoomYuvBuf(NULL)
{
    MSP_LOG_ENTER;
    m_pYuvFrameBuf = new yuvFrameBuf();
}

QtWindowRenderPlayer::~QtWindowRenderPlayer()
{
    boost::mutex::scoped_lock guard(mutexOneFramePlay);
    MSP_LOG_INFO << "[~QtWindowRenderPlayer] cid:" << m_resID;
    DeletePlayDrive();
    unsigned char* pUchar = NULL;
    if (m_pLibYuvBuf) {
        pUchar = m_pLibYuvBuf->planes[0];
        if (pUchar) {
            delete[] pUchar;
            pUchar = NULL;
        }
        delete m_pLibYuvBuf;
        m_pLibYuvBuf = NULL;
    }
    if (m_pZoomYuvBuf) {
        pUchar = m_pZoomYuvBuf->planes[0];
        if (pUchar) {
            delete[] pUchar;
            pUchar = NULL;
        }
        delete m_pZoomYuvBuf;
        m_pZoomYuvBuf = NULL;
    }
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
    unsigned char* pUchar = NULL;
    if (m_pLibYuvBuf) {
        pUchar = m_pLibYuvBuf->planes[0];
        if (pUchar) {
            delete[] pUchar;
            pUchar = NULL;
        }
        delete m_pLibYuvBuf;
        m_pLibYuvBuf = NULL;
    }
}

bool QtWindowRenderPlayer::PlayYUVFrame(YuvFrame* frame, MSISDN64 physicalRid)
{
    YuvFrame* pFrame = frame;
    if (NULL == videoDsp)
    {
        return false;
    }
    RECT wnd;
    HWND winHandle = videoDsp->GetwinHandle();
    GetWindowRect(winHandle, &wnd);
    int iWidth = wnd.right - wnd.left;
    int iHeight = wnd.bottom - wnd.top;
    if (m_WinWidth != iWidth || m_WinHeight != iHeight) {
		auto ch = pMspServ->GetVideoChannelPtr(resID);
		if (ch)
		{
			char args[16];
			snprintf(args, sizeof(args), "%d:%d", iWidth, iHeight);
			ch->ScaleReinit(args, ch->IsSwitchWindow());
		}
        if (m_pLibYuvBuf) {
            unsigned char* pUchar = NULL;
            pUchar = m_pLibYuvBuf->planes[0];
            if (pUchar) {
                delete[] pUchar;
                pUchar = NULL;
            }
            delete m_pLibYuvBuf;
            m_pLibYuvBuf = NULL;
        }
    }
    if (!m_pLibYuvBuf) {
        m_pLibYuvBuf = new YuvFrame();
        MSP_LOG_INFO << "[PlayYUVFrame] last (width,height): (" << m_WinWidth << ", " << m_WinHeight << "), get window size is change, now (width,height): (" 
            << iWidth << ", " << iHeight << "), get video stream size (width,height): (" << pFrame->w << ", " << pFrame->h << ").";;
		
		m_WinWidth = iWidth;
        m_WinHeight = iHeight;
        m_pLibYuvBuf->w = m_WinWidth;
        m_pLibYuvBuf->h = m_WinHeight;
        m_pLibYuvBuf->strides[0] = m_WinWidth;
        m_pLibYuvBuf->strides[1] = m_WinWidth / 2;
        m_pLibYuvBuf->strides[2] = m_WinWidth / 2;
        unsigned char* pUchar = new unsigned char[m_WinWidth * m_WinHeight * 3 / 2];
        m_pLibYuvBuf->planes[0] = pUchar;
        pUchar += m_WinWidth * m_WinHeight;
        m_pLibYuvBuf->planes[1] = pUchar;
        pUchar += m_WinWidth * m_WinHeight / 4;
        m_pLibYuvBuf->planes[2] = pUchar;
    }
    try {
        if (m_bFlushVideoWindow == true) {
            MSP_LOG_INFO << "[PlayYUVFrame] m_bFlushVideoWindow is true.";
            m_bFlushVideoWindow = false;
            videoDsp->ResReset();
        }
		if (0 == pFrame->type) {  // 远端画面   
			localCameraNeedShowFlag = false;
			localCameraShowCount = 0;
		} else { // 本地画面
			if (!localCameraNeedShowFlag && 10 < localCameraShowCount++) {
				localCameraNeedShowFlag = true;
				if (!m_bKeepRemoteVideoLastPic) { // 对端视频流中断，需要先刷新对端流的画面内容
					videoDsp->ClearSdlRender();
				}
			}
		}
        if (pFrame->type == 1)//本机摄像头视频流
        {
            if (!m_bIsShowVideoConfLocalWindow) {
                return true;
            }
            // 帧路由固定：本地画面始终由 attachTexture 渲染（PlayVideoStreamAttach），
            // 画面切换仅交换输出区域（见 MspVideoDsp::UpdateOutRects），避免纹理尺寸语义互相污染
            if (bFirstLocalVideo) {
                videoDsp->PlayVideoStreamAttach(pFrame);
                bFirstLocalVideo = false;
            }
            videoDsp->PlayVideoStreamAttach(pFrame);
        }
        else
        {
            if (IsStartRegionZoomIn) {// 启动区域放大功能
                if (!m_pZoomYuvBuf) {
                    m_pZoomYuvBuf = new YuvFrame();
                    unsigned char* pUchar = new unsigned char[4096 * 2160 * 3 / 2];
                    m_pZoomYuvBuf->planes[0] = pUchar;
                }
                pFrame = m_pZoomYuvBuf;
                StartZoomInRegion(frame, pFrame);
            }
            // 帧路由固定：对端画面始终由 sdlTexture 渲染（PlayVideoStream）
            if (bFirstRemoteVideo) {
                videoDsp->PlayVideoStream(pFrame);
                bFirstRemoteVideo = false;
            }
            videoDsp->PlayVideoStream(pFrame);
        }

    }
    catch (...) {
        MSP_LOG_ERROR << "QtWindowRenderPlayer PlayYUVFrame failed.";
    }

    return true;
}

void QtWindowRenderPlayer::StartZoomInRegion(YuvFrame* src_frame, YuvFrame* dst_frame)
{
    int rgblen = src_frame->w * src_frame->h * 3 + src_frame->w + sizeof(m_pYuvFrameBuf->m_bfPixmap) + sizeof(m_pYuvFrameBuf->m_biPixmap);
    //申请缓存, 存储视频帧数据
    ImageWrapper* wrapper = m_pYuvFrameBuf->alloc_picbuf(rgblen);
    if (wrapper == NULL)
    {
        MSP_LOG_INFO << "[RenderYUVFrame] RegionZoomIn produce picbuf fail, m_pYuvFrameBuf is full, cid:" << m_resID << ", rgblen:" << rgblen;
        return;
    }
    m_pYuvFrameBuf->validData(wrapper, false);//！！！防止消费者提前画图
    wrapper->w = src_frame->w;
    wrapper->h = src_frame->h;
    m_pYuvFrameBuf->SetPixmapBMPSizeInfo(wrapper->w, wrapper->h);
    eSDK_SAFE_MEMMOVE_S(wrapper->_rawdata, rgblen, &(m_pYuvFrameBuf->m_bfPixmap), sizeof(m_pYuvFrameBuf->m_bfPixmap));
    eSDK_SAFE_MEMMOVE_S(wrapper->_rawdata + sizeof(m_pYuvFrameBuf->m_bfPixmap), rgblen - sizeof(m_pYuvFrameBuf->m_bfPixmap), &(m_pYuvFrameBuf->m_biPixmap), sizeof(m_pYuvFrameBuf->m_biPixmap));
    //原视频画面数据从YUV转换为RGB
    RenderUtil::ReverseConvertYUV420ToRGB(src_frame, wrapper->_rawdata + m_pYuvFrameBuf->m_bfPixmap.bfOffBits);

    m_pYuvFrameBuf->validData(wrapper, true);   //！！！通知消费者可以画了
    wrapper->m_bImageValidFlag = true;
    m_pYuvFrameBuf->stat_produced++;
    //截取原始视频画面中选中的区域（待放大区域），更新原始画面为截取区域画面，PlayVideoStream会拉伸截取画面到视频窗口。
    CutBandYUV(src_frame, dst_frame);
}

void QtWindowRenderPlayer::getPicSize(int& width, int& height)
{
    width = m_oriwidth;
    height = m_oriheight;
}

void QtWindowRenderPlayer::SetWindowSize(int &width, int &height)
{
	m_WinWidth = width;
    m_WinHeight = height;
    if (0 != m_WinWidth % 4) {
        m_WinWidth += 4 - m_WinWidth % 4;
    }
    if (0 != m_WinHeight % 4) {
        m_WinHeight += 4 - m_WinHeight % 4;
    }
}

void QtWindowRenderPlayer::SetRegionZoomInStart(bool value, bool bLastLoadFlag)
{
    MSP_LOG_INFO << "[SetRegionZoomInStart] IsStartRegionZoomIn:" << IsStartRegionZoomIn << ", bLastLoadFlag:" << bLastLoadFlag << ", ResID:" << getResID();
	this->IsStartRegionZoomIn = value;
    if (!bLastLoadFlag)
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
void QtWindowRenderPlayer::SetPara(MspServiceMedia *pMS, int cid)
{
	pMspServ = pMS;
	resID = cid;

	RECT wnd;
	HWND winHandle = videoDsp->GetwinHandle();
	GetWindowRect(winHandle, &wnd);
	int iWidth = wnd.right - wnd.left;
	int iHeight = wnd.bottom - wnd.top;

	auto ch = pMspServ->GetVideoChannelPtr(resID);
	if (ch)
	{
		char args[16];
		snprintf(args, sizeof(args), "%d:%d", iWidth, iHeight);
		ch->ScaleSetPara(args, ch->IsSwitchWindow());
	}
}

void QtWindowRenderPlayer::switchWindow(bool bSwitchWindow)
{
    // 基类记录切换状态；渲染层同步交换对端/本地画面的输出区域
    VideoRenderPlayer::switchWindow(bSwitchWindow);
    if (NULL != videoDsp)
    {
        videoDsp->SetSwitchWindow(bSwitchWindow);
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

int  QtWindowRenderPlayer::CutBandYUV(YuvFrame* src_frame, YuvFrame* dst_frame)
{
    uint8_t* pInBuf = src_frame->planes[0];
    uint32_t width = src_frame->w;
    uint32_t height = src_frame->h;
    unsigned char* pzoomInRegionYuvFrameBuf = dst_frame->planes[0]; //区域截取后的YuvFrame存储位置
	int  length = zoomInRegion_width * zoomInRegion_height * 3 / 2;

	if (NULL == src_frame->planes[0] || NULL == src_frame->planes[1] || NULL == src_frame->planes[2] || 0 == width || 0 == height)
		return  -1;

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
		memcpy(pzoomInRegionYuvFrameBuf + offset, src_frame->planes[0] + yOffset, zoomInRegion_width);
		offset += zoomInRegion_width;
	}
    
    offset = 0;
	//u component
	for (int row = zoomInRegion_y; row < zoomInRegion_y + zoomInRegion_height; row += 2)
	{
		int uOffset = row * width / 4 + zoomInRegion_x / 2;
		memcpy(pUBuf + offset, src_frame->planes[1] + uOffset, zoomInRegion_width / 2);
		offset += zoomInRegion_width / 2;
	}

	offset = 0;
	//v component
	for (int row = zoomInRegion_y; row < zoomInRegion_y + zoomInRegion_height; row += 2)
	{
		int vOffset = row * width / 4 + zoomInRegion_x / 2;
		memcpy(pVBuf + offset, src_frame->planes[2] + vOffset, zoomInRegion_width / 2);
		offset += zoomInRegion_width / 2;
	}

	static int aaa = 0;
	aaa %= 100;
	if (aaa++ == 0) {
		MSP_LOG_INFO << "w:" << src_frame->w << ", h:" << src_frame->h << ", strides[0]:" << src_frame->strides[0] << ", strides[1]:" << src_frame->strides[1] 
            << ", strides[2]:" << src_frame->strides[2] << ", strides[3]:" << src_frame->strides[3] << ", zoomInRegion_width:" << zoomInRegion_width 
            << ", zoomInRegion_height:" << zoomInRegion_height;
	}
    dst_frame->w = zoomInRegion_width;
    dst_frame->h = zoomInRegion_height;
    dst_frame->planes[1] = pUBuf;
    dst_frame->planes[2] = pVBuf;
    dst_frame->strides[0] = zoomInRegion_width;
    dst_frame->strides[1] = zoomInRegion_width/2;
    dst_frame->strides[2] = zoomInRegion_width/2;
	return  0;
}

yuvFrameBuf* QtWindowRenderPlayer::getYuvFrameBufPtr()
{
    return m_pYuvFrameBuf;
}
