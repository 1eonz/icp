#include <thread>
#include <chrono>
#include <windowsx.h>
#include <boost/thread/locks.hpp>
#include <boost/thread/thread.hpp>
#include <boost/thread/thread_time.hpp>

#include "WsManager.h"
#include "pushflowplayer.h"
#include "msp_video_render.h"
#include "util/RenderUtil.h"
#include "common/log/logsrv.h"
#include "common/msp_common_def.h"
#include "mediasdk/yuvframeBuffer.h"
#include "mediasdk/include/media_util.h"
#include "sharememory/eSDK_Securec2.h"
#include "libyuv.h"

#pragma comment(lib,"yuv.lib")

#define MAX_WSSFLOW_SEND_FAIL_COUNT 200        // exit send thread after 200 consecutive send failures (about 4s)

static void  TDTech_resizeYUV(int yuv_w, int yuv_h, int win_w, int win_h, YuvFrame* frame, unsigned char* out_yuv)
{

    if (win_w < 16 || win_h < 9 || yuv_w <= 0 || yuv_h <= 0) return;
    unsigned char* output_yuv = nullptr;
    int output_width = yuv_w;
    int output_height = yuv_h;
    int out_size = output_width * output_height * 3 / 2;

    int input_stride_y = yuv_w;
    int input_stride_uv = yuv_w / 2;

    output_width = win_w;
    output_height = win_h;

    double ratio_w = double(yuv_w) / double(output_width);
    double ratio_h = double(yuv_h) / double(output_height);

    double ratio = ratio_w > ratio_h ? ratio_w : ratio_h;

    output_width = int(yuv_w / ratio / 4) * 4;
    output_height = int(yuv_h / ratio / 4) * 4;

    int output_stride_y = output_width;
    int output_stride_uv = output_width / 2;

    out_size = output_width * output_height * 3 / 2;
    output_yuv = new unsigned char[out_size];

/*
    libyuv::I420Scale(
        input_yuv, input_stride_y,                // 输入 Y 分量  //
        input_yuv + input_stride_y * yuv_h, input_stride_uv,    // 输入 U 分量
        input_yuv + input_stride_y * yuv_h + input_stride_uv * yuv_h / 2, input_stride_uv,  // 输入 V 分量
        yuv_w, yuv_h,                           // 输入图像尺寸
        output_yuv, output_stride_y,             // 输出 Y 分量
        output_yuv + output_stride_y * output_height, output_stride_uv, // 输出 U 分量
        output_yuv + output_stride_y * output_height + output_stride_uv * output_height / 2, output_stride_uv, // 输出 V 分量
        output_width, output_height,             // 输出图像尺寸
        libyuv::kFilterBilinear                  // 使用双线性插值进行缩放
    );
*/
    libyuv::I420Scale(
        frame->planes[0], input_stride_y,                // 输入 Y 分量  //
        frame->planes[1], input_stride_uv,    // 输入 U 分量
        frame->planes[2], input_stride_uv,  // 输入 V 分量
        yuv_w, yuv_h,                           // 输入图像尺寸
        output_yuv, output_stride_y,             // 输出 Y 分量
        output_yuv + output_stride_y * output_height, output_stride_uv, // 输出 U 分量
        output_yuv + output_stride_y * output_height + output_stride_uv * output_height / 2, output_stride_uv, // 输出 V 分量
        output_width, output_height,             // 输出图像尺寸
        libyuv::kFilterBilinear                  // 使用双线性插值进行缩放
    );

    


    //set black
    memset(out_yuv, 16, win_w * win_h);
    memset(out_yuv + win_w * win_h, 128, win_w * win_h / 4);
    memset(out_yuv + win_w * win_h * 5 / 4, 128, win_w * win_h / 4);


    // 计算居中的位置
    int offset_x = 0;
    offset_x = (win_w - output_width) / 2; //水平平铺
    
    int offset_y = (win_h - output_height) / 2;
    //int offset_y = 0;


    // 设置源图像和目标图像的偏移和步幅
    const uint8_t* src_y = output_yuv;
    const uint8_t* src_u = output_yuv + output_width * output_height;
    const uint8_t* src_v = output_yuv + output_width * output_height * 5 / 4;
    int src_stride_y = output_width;
    int src_stride_u = output_width / 2;
    int src_stride_v = output_width / 2;

    uint8_t* dst_y = out_yuv;
    uint8_t* dst_u = out_yuv + win_w * win_h;
    uint8_t* dst_v = out_yuv + win_w * win_h * 5 / 4;
    int dst_stride_y = win_w;
    int dst_stride_u = win_w / 2;
    int dst_stride_v = win_w / 2;



    // 将720P图像复制到1080P图像的居中位置
    libyuv::I420Copy(src_y, src_stride_y,
        src_u, src_stride_u,
        src_v, src_stride_v,
        dst_y + offset_x + offset_y * dst_stride_y, dst_stride_y,
        dst_u + offset_x / 2 + offset_y * dst_stride_u / 2, dst_stride_u,
        dst_v + offset_x / 2 + offset_y * dst_stride_v / 2, dst_stride_v,
        output_width, output_height);

    if (output_yuv)
        delete[] output_yuv;
}

/**************** class *********************/
//PushflowRenderPlayer：视频通过websocket流推送给webGL前端播放画面

PushflowRenderPlayer::PushflowRenderPlayer(int type, int cid, long long userId, long long peerUserId)
    : VideoRenderPlayer(type, cid, userId, peerUserId)
    , pWssflowSslSession(NULL)
    , pWssflowNormalSession(NULL)
    , isStartWssSend(false)
    , m_bStartPlaySuccess(false)
    , m_iWssflowRecvYuvCount(0)
    , m_iWssflowWriteFailCount(0)
    , m_iWssflowReadDataFailCount(0)
    , m_iWssflowReadQueueYuvCount(0)
    , m_iWssflowSendCount(0)
    , m_fmtWidth(0)
    , m_fmtHeight(0)
    , m_pLastYuvData(NULL)
    , m_pLastLocalYuvData(NULL)
    , m_iwssflowPort(-1)
    , m_iWssflowDiscardStatistic(0)
    , m_isFirstFrame(true)
	, iLCameraPicW(16)
	, iLCameraPicH(9)
	, m_bSendThreadExit(false)
	, m_iConsecutiveSendFailCount(0)
	, m_bYuvSessionSeen(false)
{
    m_pYuvFrameBuf = std::make_shared<yuvFrameBuf>();
}

PushflowRenderPlayer::~PushflowRenderPlayer()
{
    MSP_LOG_ENTER;
    // 9.2 stop and join the send thread before releasing the buffer, so the thread
    // can never touch this object after destruction
    requestSendThreadExit();
    joinSendThread();

    if (NULL != m_pLastYuvData) {
        free(m_pLastYuvData);
    }
    if (NULL != m_pLastLocalYuvData) {
        free(m_pLastLocalYuvData);
    }
    // only drop this player reference; in-flight async_write callbacks keep the
    // buffer alive and release it when the last write completes
    m_pYuvFrameBuf.reset();
    MSP_LOG_EXIT;
}

void PushflowRenderPlayer::startPlay()
{
    boost::mutex::scoped_lock guard(mutexOneFramePlay);
    m_bStopFlag = false;
    // 9.2 if the previous send thread is still running, request exit and join it first
    requestSendThreadExit();
    joinSendThread();

    m_bStartPlaySuccess = false;
    m_bYuvSessionSeen = false;
    m_iConsecutiveSendFailCount = 0;
    m_bSendThreadExit.store(false);
    // the alive flag is owned by the player, the thread only keeps a weak_ptr, so a
    // stale thread can never touch a destroyed object
    m_pSendThreadAlive = std::make_shared<std::atomic<bool>>(true);
    std::weak_ptr<std::atomic<bool>> weakAlive = m_pSendThreadAlive;
    try {
        m_sendThread = std::thread([this, weakAlive]() {
            MSP_LOG_INFO << "Start new SendWssflow thread, cid:" << m_resID << ", tid:" << GetCurrentThreadId();
            isStartWssSend = true;
            long long lastTimeMs = std::chrono::duration_cast<std::chrono::milliseconds>(
                std::chrono::system_clock::now().time_since_epoch()
                ).count();
            long long curTimeMs = 0;
            long long diffTimeMs = 0;
            while (1) {
                std::shared_ptr<std::atomic<bool>> alive = weakAlive.lock();
                if (!alive || false == alive->load() || true == m_bSendThreadExit.load()) {
                    MSP_LOG_INFO << "SendWssflowThread exit by alive flag, cid:" << m_resID;
                    break;
                }
                Sleep(2); //2ms
                curTimeMs = std::chrono::duration_cast<std::chrono::milliseconds>(
                    std::chrono::system_clock::now().time_since_epoch()
                    ).count();
                diffTimeMs = curTimeMs - lastTimeMs;
                if (38 < diffTimeMs) { // 25 fps
                    if (43 < diffTimeMs) {
                        MSP_LOG_INFO << "SendWssflow timeout:" << diffTimeMs;
                    }
                    if (false == isStartWssSend) {
                        // release this player reference only; in-flight async_write
                        // callbacks keep the old buffer alive until the last write ends
                        boost::mutex::scoped_lock fmtGuard(mutexChangeFmtType);
                        m_pYuvFrameBuf.reset();
                        isStartWssSend = true;
                        break;
                    }
                    SendWssflowThread();
                    lastTimeMs = curTimeMs;
                }
            }
            MSP_LOG_INFO << "[ThreadExit] SendWssflow thread exit, cid:" << m_resID << ", tid:" << GetCurrentThreadId();
        });
        m_bStartPlaySuccess = true;
    }
    catch (const std::exception &e) {
        MSP_LOG_ERROR << "[PushflowRenderPlayer] startPlay create SendWssflow thread failed, cid:" << m_resID << ", what:" << e.what();
    }
    catch (...) {
        MSP_LOG_ERROR << "[PushflowRenderPlayer] startPlay create SendWssflow thread failed, unknown exception, cid:" << m_resID;
    }
}

void PushflowRenderPlayer::stopPlay()
{
    MSP_LOG_INFO << "[PushflowRenderPlayer] stopPlay cid:" << m_resID;
    mutexOneFramePlay.lock();
    m_bStopFlag = true;
    mutexOneFramePlay.unlock();
}

void PushflowRenderPlayer::endPlay()
{
    MSP_LOG_INFO << "[PushflowRenderPlayer] endPlay cid:" << m_resID;
    {
        boost::mutex::scoped_lock guard(mutexOneFramePlay);
        m_bStopFlag = true;
        // 9.2 notify the send thread to exit (alive flag invalid + stop flag), then join it
        requestSendThreadExit();
    }
    joinSendThread();
    MSP_LOG_INFO << "[PushflowRenderPlayer] SendWssflow thread joined, cid:" << m_resID;
    WsManager::getInstance()->ReleaseYuvSession(m_resID);
}

bool PushflowRenderPlayer::PlayYUVFrame(YuvFrame* frame, MSISDN64 physicalRid)
{
    try {
        if (frame->type == 1)
        {
            if (!m_bIsShowVideoConfLocalWindow) {
                return true;
            }
            if (NULL == m_pLastYuvData) {
                m_pLastYuvData = (unsigned char*)calloc(YUV_4K_SIZE, sizeof(unsigned char));
                if (NULL == m_pLastYuvData) {
                    MSP_LOG_WARNING << "m_pLastYuvData calloc " << YUV_4K_SIZE << " bytes fail!";
                }
                else {
                    memset(m_pLastYuvData, 0, YUV_4K_SIZE);
                    MSP_LOG_INFO << "m_pLastYuvData calloc " << YUV_4K_SIZE << " bytes success!";
                }
            }
            if (NULL == m_pLastLocalYuvData) {
                m_pLastLocalYuvData = (unsigned char*)calloc(YUV_4K_SIZE, sizeof(unsigned char));
                if (NULL == m_pLastLocalYuvData) {
                    MSP_LOG_WARNING << "m_pLastLocalYuvData calloc " << YUV_4K_SIZE << " bytes fail!";
                }
                else {
                    memset(m_pLastLocalYuvData, 0, YUV_4K_SIZE);
                    MSP_LOG_INFO << "m_pLastLocalYuvData calloc " << YUV_4K_SIZE << " bytes success!";
                }

            }
            WriteWssflow(frame, m_bSwitchWindow ? 0 : 1); // switched: local as main picture
        }
        else
        {
            WriteWssflow(frame, m_bSwitchWindow ? 1 : 0); // switched: remote as attach picture
        }
    }
    catch (...) {
        MSP_LOG_ERROR << "PushflowRenderPlayer failed.";
    }
    return true;
}

void PushflowRenderPlayer::requestSendThreadExit()
{
    m_bSendThreadExit.store(true);
    std::shared_ptr<std::atomic<bool>> alive = m_pSendThreadAlive;
    if (alive) {
        alive->store(false);
    }
    boost::mutex::scoped_lock guard(mutexChangeFmtType);
    isStartWssSend = false;
}

void PushflowRenderPlayer::joinSendThread()
{
    if (m_sendThread.joinable()) {
        m_sendThread.join();
    }
}

void PushflowRenderPlayer::SendWssflowThread() {    
	mutexChangeFmtType.lock();
	if (-1 == m_iwssflowPort) {
		mutexChangeFmtType.unlock();
		m_iwssflowPort = WsManager::getInstance()->getSessionPort(m_resID);
		return;
	}
	// query the wssflow session state once per frame; -1 means the session is gone.
	// this single query replaces the hasYuvSession + getHasSendingPacketsCount double locking.
	int sendingNums = WsManager::getInstance()->getHasSendingPacketsCount(m_iwssflowPort);
	if (sendingNums < 0) {
		if (true == m_bYuvSessionSeen) {
			m_iConsecutiveSendFailCount++;
			if (0 == (m_iConsecutiveSendFailCount % 50)) {
				MSP_LOG_WARNING << "SendWssflow yuv session invalid, fail count:" << m_iConsecutiveSendFailCount
					<< ", cid:" << m_resID << ", port:" << m_iwssflowPort;
			}
			if (m_iConsecutiveSendFailCount >= MAX_WSSFLOW_SEND_FAIL_COUNT) {
				mutexChangeFmtType.unlock();
				MSP_LOG_ERROR << "SendWssflow yuv session lost over " << MAX_WSSFLOW_SEND_FAIL_COUNT
					<< " times, exit thread, cid:" << m_resID << ", port:" << m_iwssflowPort;
				m_bSendThreadExit.store(true);
				return;
			}
		}
		mutexChangeFmtType.unlock();
		return;
	}
	m_bYuvSessionSeen = true;
	m_iConsecutiveSendFailCount = 0;

	std::shared_ptr<yuvFrameBuf> pYuvFrameBuf = m_pYuvFrameBuf;
	if (!pYuvFrameBuf) {
		mutexChangeFmtType.unlock();
		MSP_LOG_WARNING << "SendWssflow videoRender is NULL";
		return;
	}
	ImageWrapper* m_imagePic = pYuvFrameBuf->peek_picbuf();
	if (NULL == m_imagePic)
	{
		mutexChangeFmtType.unlock();
		return;
	}
	if (NULL == m_imagePic->_rawdata)
	{
		mutexChangeFmtType.unlock();
		if (0 == m_iWssflowReadDataFailCount % MAX_WSSFLOW_SLICE) {
			MSP_LOG_WARNING << "SendWssflow Failed " << m_iWssflowReadDataFailCount << " times, consume picbuf buffer data is bad for cid:" << m_resID;
		}
		m_iWssflowReadDataFailCount++;
		return;
	}

	m_iWssflowReadQueueYuvCount++;
	if (m_imagePic->m_bImageValidFlag)
	{
		if (1 > sendingNums) {
			if (iSendWidth != m_imagePic->w || iSendHeight != m_imagePic->h) {
				MSP_LOG_INFO << "SendWssflow Fmt Changed, Start!";
				if (!m_isFirstFrame) {
					Sleep(200);
				} else {
					m_isFirstFrame = false;
				}
				MSP_LOG_INFO << "SendWssflow Fmt Changed, old width:height=" << iSendWidth << ":" << iSendHeight << ", new width:height=" << m_imagePic->w << ":" << m_imagePic->h;
				iSendWidth = m_imagePic->w;
				iSendHeight = m_imagePic->h;
			}
			if (0 == m_iWssflowSendCount % MAX_WSSFLOW_SLICE) {
				MSP_LOG_INFO << "SendWssflow get:" << m_iWssflowReadQueueYuvCount << ", send:" << m_iWssflowSendCount << " frames, cid:" << m_resID;
			}
			m_iWssflowSendCount++;
			if (false == WsManager::getInstance()->sendFlow(m_iwssflowPort, m_imagePic->_rawdata, (m_imagePic->w) * (m_imagePic->h) * 3 / 2, pYuvFrameBuf)) {
				m_iConsecutiveSendFailCount++;
			}
			else {
				m_iConsecutiveSendFailCount = 0;
			}
		} else {
			if (0 == m_iWssflowDiscardStatistic % MAX_WSSFLOW_SLICE) {
				MSP_LOG_INFO << "SendWssflow has " << m_iWssflowDiscardStatistic << " frames data not send over. cid=" << m_resID;
			}
			m_iWssflowDiscardStatistic++;
		}
		pYuvFrameBuf->release_picbuf();
		mutexChangeFmtType.unlock();
	} else {
		pYuvFrameBuf->release_picbuf();
		mutexChangeFmtType.unlock();
		MSP_LOG_WARNING << "SendWssflow--->[Video] Current video image is invalid for cid:" << m_resID;
	}
}

void PushflowRenderPlayer::SetPara(MspServiceMedia *pMS, int cid)
{
	pMspServ = pMS;
	resID = cid;

	auto ch = pMspServ->GetVideoChannelPtr(resID);
	if (ch)
	{
		char args[16];
		snprintf(args, sizeof(args), "%d:%d", m_fmtWidth, m_fmtHeight);
		// 统一取通道实时切换状态，避免服务线程 SwitchWindow 已翻转通道但渲染器成员尚未更新时，
		// 用旧的布局状态做缩放重配置，与刚完成的重配置互相覆盖
		ch->ScaleSetPara(args, ch->IsSwitchWindow());
	}
}

void PushflowRenderPlayer::setFmtType(std::string fmtType, int width, int height)
{
    boost::mutex::scoped_lock guard(mutexOneFramePlay);
    std::shared_ptr<yuvFrameBuf> pYuvFrameBuf;
    int sendingNums = 0, iWaitWssflowSendCount = 0;

    mutexChangeFmtType.lock();
    m_bStopFlag = true;

    // Keep the current yuvFrameBuf when the target size is unchanged. Recreating it on
    // every layout refresh creates a new buffer plus a delayed release thread each time,
    // which is the main resource churn during long-time patrol.
    int iTargetW = width > 2560 ? 2560 : width;
    int iTargetH = height > 1440 ? 1440 : height;
    if (0 != iTargetW % 4) {
        iTargetW += 4 - iTargetW % 4;
    }
    if (0 != iTargetH % 4) {
        iTargetH += 4 - iTargetH % 4;
    }
    if ((m_pYuvFrameBuf) && (width > 0) && (height > 0) && (iTargetW == m_fmtWidth) && (iTargetH == m_fmtHeight)) {
        m_bStopFlag = false;
        mutexChangeFmtType.unlock();
        MSP_LOG_INFO << "setFmtType skip, fmt unchanged, width:height=" << width << ":" << height << ", cid:" << m_resID;
        return;
    }

    sendingNums = WsManager::getInstance()->getHasSendingPacketsCount(m_iwssflowPort);
    while (0 < sendingNums && iWaitWssflowSendCount++ < 400) {
        Sleep(5);
        sendingNums = WsManager::getInstance()->getHasSendingPacketsCount(m_iwssflowPort);
    }
    
    MSP_LOG_INFO << "setFmtType in_Width:in_Height=" << width << ":" << height;

    pYuvFrameBuf = m_pYuvFrameBuf;
    m_pYuvFrameBuf = std::make_shared<yuvFrameBuf>();
    MSP_LOG_INFO << "setFmtType old_Width:old_Height=" << m_fmtWidth << ":" << m_fmtHeight << ", wssflow has " << sendingNums << " not send over.";
    //if (-1 == width) {
    //}
    //else if ((-1 != width) && (-1 != height)) {
    //    int BASE_WITHD = 16;
    //    int BASE_HEIGHT = 9;
    //    int iWidth = width > 2560 ? 2560 : width;
    //    int iHeight = height > 1440 ? 1440 : height;
    //    int baseHeight = iWidth * BASE_HEIGHT / BASE_WITHD;
    //    int baseWidth = iHeight * BASE_WITHD / BASE_HEIGHT;
    //    if (baseHeight <= iHeight) {
    //        m_fmtWidth = iWidth;
    //        m_fmtHeight = baseHeight;
    //    }
    //    else if (baseWidth <= iWidth) {
    //        m_fmtWidth = baseWidth;
    //        m_fmtHeight = iHeight;
    //    }
    //    if (0 != m_fmtWidth % 4) {
    //        m_fmtWidth += 4 - m_fmtWidth % 4;
    //    }
    //    if (0 != m_fmtHeight % 4) {
    //        m_fmtHeight += 4 - m_fmtHeight % 4;
    //    }
    //}
    //else {
    //    if (width >= 1600) {
    //        m_fmtWidth = 1920;
    //        m_fmtHeight = 1080;
    //    }
    //    else if (width >= 1280 && width < 1600) {
    //        m_fmtWidth = 1280;
    //        m_fmtHeight = 720;
    //    }
    //    else {
    //        m_fmtWidth = 352;
    //        m_fmtHeight = 288;
    //    }
    //}
      int iWidth = width > 2560 ? 2560 : width;
      int iHeight = height > 1440 ? 1440 : height;

      //iWidth = iWidth < 352 ? 352 : iWidth;
      //iHeight = iHeight < 288 ? 288 : iHeight;

    m_fmtWidth = iWidth;
    m_fmtHeight = iHeight;
    if (0 != m_fmtWidth % 4) {
        m_fmtWidth += 4 - m_fmtWidth % 4;
    }
    if (0 != m_fmtHeight % 4) {
        m_fmtHeight += 4 - m_fmtHeight % 4;
    }
    m_bStopFlag = false;
    mutexChangeFmtType.unlock();
    // release this player reference only; in-flight writes keep the old buffer alive
    pYuvFrameBuf.reset();
    MSP_LOG_INFO << "setFmtType In_Width:In_Height=" << width << ":" << height << ", fmtWidth:fmtHeight=" << m_fmtWidth << ":" << m_fmtHeight;
}

int PushflowRenderPlayer::CoverAttachYUV(YuvFrame* frame, uint8_t* pAttach, int xPos, int yPos, int attW, int attH)
{
    int intSize = sizeof(int);
    uint32_t width = frame->w;
    uint32_t height = frame->h;
    uint8_t* frameplanes0 = frame->planes[0];
    uint8_t* frameplanes1 = frame->planes[1];
    uint8_t* frameplanes2 = frame->planes[2];

    if (NULL == frameplanes0 || NULL == frameplanes1 || NULL == frameplanes2 || 0 == width || 0 == height) {
        return  -1;
    }
    uint8_t* pYBuf = pAttach;
    uint8_t* pUBuf = pAttach + attW * attH;
    uint8_t* pVBuf = pAttach + attW * attH * 5 / 4;

    int offset = 0;
    //y component
    for (int row = yPos; row < yPos + attH; ++row)
    {
        int yOffset = row * width + xPos;
        memcpy(frameplanes0 + yOffset, pYBuf + offset, attW);
        offset += attW;
    }

    offset = 0;
    //u component
    for (int row = yPos; row < yPos + attH; row += 2)
    {
        int uOffset = row * width / 4 + xPos / 2;
        memcpy(frameplanes1 + uOffset, pUBuf + offset, attW / 2);
        offset += attW / 2;
    }

    offset = 0;
    //v component
    for (int row = yPos; row < yPos + attH; row += 2)
    {
        int vOffset = row * width / 4 + xPos / 2;
        memcpy(frameplanes2 + vOffset, pVBuf + offset, attW / 2);
        offset += attW / 2;
    }
    return 0;
}

void PushflowRenderPlayer::WriteWssflow(YuvFrame* frame, int type)
{
    if ((0 == m_fmtWidth) || (0 == m_fmtHeight)) {
        return;
    }
    YuvFrame* pFrame = frame;
    YuvFrame yuvFrame = {0};
	int yuvYLen = m_fmtWidth * m_fmtHeight;
	int yuvULen = m_fmtWidth * m_fmtHeight / 4;
	int yuvVLen = m_fmtWidth * m_fmtHeight / 4;
    int intSize = sizeof(int);
    int rgblen = m_fmtWidth * m_fmtHeight * 3 / 2;// +intSize * 6;
	int tmpW = 0;
    uint8_t* buf = NULL;
	ImageWrapper* wrapper = NULL; 

	if (!m_bKeepRemoteVideoLastPic && NULL != m_pLastYuvData) { // 对端视频流中断，需要先刷新对端流的画面内容
		memset(m_pLastYuvData, 0, YUV_4K_SIZE);
	}
	if (NULL != m_pLastYuvData) {
		if (0 == type) {//保留最后一帧对端视频图像的数据，用于整合本地摄像头画面
			buf = m_pLastYuvData;
			//w
			int* pValue = (int*)buf;
			*pValue = frame->w;
			buf += intSize;
			//h
			pValue = (int*)buf;
			*pValue = frame->h;
			buf += intSize;
			//y
			int iDateLen = frame->w * frame->h;
			eSDK_MEMCPY(buf, iDateLen, frame->planes[0], iDateLen);
			buf += iDateLen;
			iDateLen /= 4;
			//u
			eSDK_MEMCPY(buf, iDateLen, frame->planes[1], iDateLen);
			buf += iDateLen;
			//v
			eSDK_MEMCPY(buf, iDateLen, frame->planes[2], iDateLen);
		}
	}
    if (0 == type) {  // 远端画面       
        if (0 == m_iWssflowRecvYuvCount%MAX_WSSFLOW_SLICE) {
            MSP_LOG_INFO << "PushflowRenderPlayer::WriteWssflow, get " << m_iWssflowRecvYuvCount << " remote yuv data, cid:" << m_resID;
        }
        m_iWssflowRecvYuvCount++;
        localCameraNeedShowFlag = false;
        localCameraShowCount = 0;
    } else { // 本地画面
        if (!localCameraNeedShowFlag && 10 < localCameraShowCount++) {
            localCameraNeedShowFlag = true;
        }
    }
    if (NULL != m_pLastYuvData) {//本地有摄像头，且数据已经收到过
        if (1 == type) {//当前为本地摄像头数据，整合本摄像头的数据到对端视频画面中
			if (iLCameraPicW != frame->w || iLCameraPicH != frame->h) {
				iLCameraPicW = frame->w;
				iLCameraPicH = frame->h;
			}
            buf = m_pLastYuvData;
            int iXPos = 0;
            int iYPos = 0;
            int iWidth = 0;
            int iHeight = 0;
            int* pWidth = (int*)buf;
            buf += intSize;
            int* pHeight = (int*)buf;
            buf += intSize;
            if (*pWidth == 0 || *pHeight == 0) {//如果对端没有摄像头，没有LastYuvData，需要初始化远端摄像头画面显示本地摄像头
                MSP_LOG_INFO << "create empty m_pLastYuvData cid:" << m_resID;
                unsigned char iValue128 = 128;
                *pWidth = m_fmtWidth;
                *pHeight = m_fmtHeight;
                memset(buf, 0, m_fmtWidth * m_fmtHeight);
                buf += m_fmtWidth * m_fmtHeight;
                memset(buf, 128, m_fmtWidth * m_fmtHeight / 4);
                buf += m_fmtWidth * m_fmtHeight / 4;
                memset(buf, 128, m_fmtWidth * m_fmtHeight / 4);
            }
            if (1920 <= *pWidth) {
                iWidth = *pWidth / 5;
                iHeight = *pHeight / 5;
            } else if (1280 <= *pWidth) {
                iWidth = *pWidth / 4;
                iHeight = *pHeight / 4;
            } else {
                iWidth = *pWidth / 3;
                iHeight = *pHeight / 3;
            }
			if (iHeight >= iWidth) {
				if (1920 <= *pWidth) {
					iWidth = *pWidth / 4;
					iHeight = iWidth * frame->h / frame->w;
				} else if (1280 <= *pWidth) {
					iWidth = *pWidth / 3;
					iHeight = iWidth * frame->h / frame->w;
				} else {
					iWidth = *pWidth / 2;
					iHeight = iWidth * frame->h / frame->w;
				}
			}
			if (1280 <= *pWidth) {
				iHeight += 48;
			}

			tmpW = (int)((float)iLCameraPicW / (float)iLCameraPicH * (float)iHeight);
			if (iWidth > tmpW) {
				iWidth = tmpW;
			} else {
				iHeight = (int)((float)iWidth * (float)iLCameraPicH / (float)iLCameraPicW);
			}
            iWidth -= iWidth % 4;
            iHeight -= iHeight % 4;
            iXPos = *pWidth - iWidth;
            iYPos = *pHeight - iHeight;
            //将本地摄像头视频画面缩小到iWidth * iHeight并存入m_pLastLocalYuvData，防止m_pLastLocalYuvData存储不下缩小后的数据。
            if (!RenderUtil::static_ScalerVideoFrame(pFrame, m_pLastLocalYuvData + intSize + intSize, iWidth, iHeight)) {
                MSP_LOG_INFO << "m_pLastYuvData, ms_video_scalercontext_convert fail, type=" << type << ", src_w:" << pFrame->w << ",src_h:" << pFrame->h << ";  dst_w:" << iWidth << ",dst_h:" << iHeight << ", cid:" << m_resID << " yuv data lengh:" << rgblen;
                return;
            }
            //保留最后一帧本地摄像头图像的数据，用于整合对端摄像头画面
            buf = m_pLastLocalYuvData;
            //w
            int* pValue = (int*)buf;
            *pValue = iWidth;
            buf += intSize;
            //h
            pValue = (int*)buf;
            *pValue = iHeight;
            buf += intSize;

			if (!localCameraNeedShowFlag) { // 当对端画面数据正常接收时，就不需要整合本端摄像头与对端画面
				return;
			}
			buf = m_pLastYuvData;
			pWidth = (int*)buf;
			buf += intSize;
			pHeight = (int*)buf;
			buf += intSize;
            yuvFrame.w = *pWidth;
            yuvFrame.h = *pHeight;
            yuvFrame.planes[0] = buf;
            yuvFrame.planes[1] = buf + (*pWidth) * (*pHeight);
            yuvFrame.planes[2] = buf + (*pWidth) * (*pHeight) * 5 / 4;
            yuvFrame.strides[0] = yuvFrame.w;
            yuvFrame.strides[1] = yuvFrame.w / 2;
            yuvFrame.strides[2] = yuvFrame.w / 2;
            //将本地摄像头视频画面缩小后的数据，插入到yuvFrame远端视频画面中的iXPos, iYPos位置,大小为：iWidth * iHeight。
            CoverAttachYUV(&yuvFrame, m_pLastLocalYuvData + intSize + intSize, iXPos, iYPos, iWidth, iHeight);
            pFrame = &yuvFrame;
        } else if(0 == type) {//接收到对端摄像头数据，整合本摄像头的数据到对端视频画面中
            buf = m_pLastLocalYuvData;
            int* pWidth = (int*)buf;
            buf += intSize;
            int* pHeight = (int*)buf;
            buf += intSize;
            int iXPos = pFrame->w - *pWidth;
            int iYPos = pFrame->h - *pHeight;
            int iWidth = *pWidth;
            int iHeight = *pHeight;
			if (iXPos < 0 || iYPos < 0)
			{
				iWidth = pFrame->w / 4;
				iHeight = pFrame->h / 4;
				iXPos = pFrame->w - iWidth;
				iYPos = pFrame->h - iHeight;
			}
			// 整合本端摄像头与对端画面
            CoverAttachYUV(pFrame, buf, iXPos, iYPos, iWidth, iHeight);
        }
    }  
	//-- 使用缓存存储视频帧数据，保证MS过滤器性能
	mutexChangeFmtType.lock();
	std::shared_ptr<yuvFrameBuf> pYuvFrameBuf = m_pYuvFrameBuf;
	if (!pYuvFrameBuf) {
		mutexChangeFmtType.unlock();
		return;
	}
	wrapper = pYuvFrameBuf->alloc_picbuf(rgblen);
	if (wrapper == NULL) {
		mutexChangeFmtType.unlock();
		if (0 == m_iWssflowWriteFailCount % MAX_WSSFLOW_SLICE) {
			MSP_LOG_INFO << "PushflowRenderPlayer::WriteWssflow, produce picbuf fail due to full, cid:" << m_resID << " for lengh:" << rgblen;
		}
		m_iWssflowWriteFailCount++;
		return;
	}
	pYuvFrameBuf->validData(wrapper, false);//！！！防止消费者提前画图
	wrapper->w = m_fmtWidth;
	wrapper->h = m_fmtHeight;
	mutexChangeFmtType.unlock();
	if ((m_fmtWidth != pFrame->w) || (m_fmtHeight != pFrame->h)) { //视频源数据宽高和目标不一致，需要转换
		if (m_openfilter == 1){
			TDTech_resizeYUV(pFrame->w, pFrame->h, m_fmtWidth, m_fmtHeight, pFrame, wrapper->_rawdata);
		}
		else {
			if (!m_videoResizeMode) {  //0 自适应 1 平铺
				//concertYuv
				TDTech_resizeYUV(pFrame->w, pFrame->h, m_fmtWidth, m_fmtHeight, pFrame, wrapper->_rawdata);
			}
			else {
				if (!RenderUtil::static_ScalerVideoFrame(pFrame, wrapper->_rawdata, m_fmtWidth, m_fmtHeight)) {
					//MSP_LOG_INFO << "------------------- " << __FUNCTION__;
					wrapper->m_bImageValidFlag = false;
					pYuvFrameBuf->validData(wrapper, true);   //！！！通知消费者可以画了
					MSP_LOG_INFO << "PushflowRenderPlayer::WriteWssflow 2, ms_video_scalercontext_convert fail, type=" << type << ", src_w:" << pFrame->w << ",src_h:" << pFrame->h << ";  dst_w:" << m_fmtWidth << ",dst_h:" << m_fmtHeight << ", cid:" << m_resID << " yuv data lengh:" << rgblen;
					return;
				}
			}
		}
    } else {
        //使用memcpy拷贝
        buf = wrapper->_rawdata;
        //y
        eSDK_MEMCPY(buf, yuvYLen, pFrame->planes[0], yuvYLen);
        buf += yuvYLen;
        //u
        eSDK_MEMCPY(buf, yuvULen, pFrame->planes[1], yuvULen);
        buf += yuvULen;
        //v
        eSDK_MEMCPY(buf, yuvVLen, pFrame->planes[2], yuvVLen);
    }
    mutexChangeFmtType.lock();
    pYuvFrameBuf->validData(wrapper, true);   //！！！通知消费者可以画了
	wrapper->m_bImageValidFlag = true;
	pYuvFrameBuf->stat_produced++;
    mutexChangeFmtType.unlock();
}

yuvFrameBuf* PushflowRenderPlayer::getYuvFrameBufPtr()
{
    return m_pYuvFrameBuf.get();
}

std::shared_ptr<yuvFrameBuf> PushflowRenderPlayer::getYuvFrameBufShared()
{
    return m_pYuvFrameBuf;
}