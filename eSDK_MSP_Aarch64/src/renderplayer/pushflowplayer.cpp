#include <thread>
#include <boost/thread/locks.hpp>
#include <boost/thread/thread.hpp>
#include <boost/thread/thread_time.hpp>

#include "WsManager.h"
#include "pushflowplayer.h"
#include "msp_video_render.h"
#include "util/RenderUtil.h"
#include "mediasdk/yuvframeBuffer.h"
#include "mediasdk/include/media_util.h"
#include "common/semaphore.h"
#include "common/log/logsrv.h"
#include "common/eSDK_Securec2.h"
#include "common/msp_common_def.h"
#include "libyuv.h"
#include <chrono>


// 本地摄像头帧活跃超时(毫秒)：超时后退回“对端推送频率”驱动输出
static const long long WSSFLOW_LOCAL_FRAME_ACTIVE_MS = 500;

static void  TDTech_resizeYUV(int yuv_w, int yuv_h, int win_w, int win_h, YuvFrame* frame, unsigned char* out_yuv)
{

    if (win_w < 16 || win_h < 9 || yuv_w <= 0 || yuv_h <= 0) return;
    unsigned char* output_yuv = nullptr;
    int output_width = yuv_w;
    int output_height = yuv_h;
    int out_size = output_width * output_height * 3 / 2;

    int input_stride_y = (frame->strides[0] > 0) ? frame->strides[0] : yuv_w;
    int input_stride_u = (frame->strides[1] > 0) ? frame->strides[1] : (yuv_w / 2);
    int input_stride_v = (frame->strides[2] > 0) ? frame->strides[2] : (yuv_w / 2);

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
        frame->planes[1], input_stride_u,    // 输入 U 分量
        frame->planes[2], input_stride_v,  // 输入 V 分量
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
    , m_iWssflowWriteFailCount(0)
    , m_iWssflowReadFailCount(0)
    , m_iWssflowSendCount(0)
    , m_fmtWidth(0)
    , m_fmtHeight(0)
    , m_pLastYuvData(NULL)
    , m_pLastLocalYuvData(NULL)
    , m_iLastLocalFrameMs(0)
    , m_iwssflowPort(-1)
    , m_iWssflowDiscardStatistic(0)
{
    m_pYuvFrameBuf = new yuvFrameBuf();
}

PushflowRenderPlayer::~PushflowRenderPlayer()
{
    MSP_LOG_ENTER;
    
    if (NULL != m_pLastYuvData) {
        free(m_pLastYuvData);
    }
    if (NULL != m_pLastLocalYuvData) {
        free(m_pLastLocalYuvData);
    }
    MSP_LOG_EXIT;
}

void PushflowRenderPlayer::startPlay()
{
    boost::mutex::scoped_lock guard(mutexOneFramePlay);
    m_bStopFlag = false;
    boost::asio::io_context ioc{ 1 };
    boost::thread wsThread([&](PushflowRenderPlayer* obj) {
        MSP_LOG_INFO << "Start new SendWssflow thread";
        obj->SendWssflowThread();
        MSP_LOG_INFO << "Stop new SendWssflow thread";
        }, this);
    wsThread.detach();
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
    mutexOneFramePlay.lock();
    m_bStopFlag = true;
    mutexOneFramePlay.unlock();
    int iCloseCount = 0;
    mutexChangeFmtType.lock();
    isStartWssSend = false;
    mutexChangeFmtType.unlock();
    while (false == isStartWssSend) {
        Sleep(10);
        if (500 < iCloseCount++) {
            MSP_LOG_ERROR << "[PushflowRenderPlayer] SendWssflow thread is not over, cid:" << m_resID;
            break;
        }
    }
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
            m_iLastLocalFrameMs = (long long)std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
            WriteWssflow(frame, m_bSwitchWindow ? 0 : 1); // 已切换：本地画面作为主画面推流
        }
        else
        {
            { // 本地摄像头有流时，输出由本地帧按摄像头频率驱动；否则按对端推送频率驱动
                long long _nowMs = (long long)std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
                bool _localCamActive = (m_iLastLocalFrameMs > 0) && (_nowMs - m_iLastLocalFrameMs <= WSSFLOW_LOCAL_FRAME_ACTIVE_MS);
                WriteWssflow(frame, m_bSwitchWindow ? 1 : 0, !_localCamActive);
            } // 已切换：远端画面作为角标画面
        }
    }
    catch (...) {
        MSP_LOG_ERROR << "PushflowRenderPlayer failed.";
    }
    return true;
}

void PushflowRenderPlayer::SendWssflowThread() {
    isStartWssSend = true;
    MSP_LOG_INFO << "SendWssflowThread cid:" << m_resID;
    int iWidth = 0, iHeight = 0;
    while (1) {
        mutexChangeFmtType.lock();
        if (false == isStartWssSend) {
            boost::thread wsThread([&](void* obj) {
                releaseYuvFrameBuf(obj);
                }, m_pYuvFrameBuf);
            wsThread.detach();
            mutexChangeFmtType.unlock();
            isStartWssSend = true;
            break;
        }
        if (-1 == m_iwssflowPort) {
            mutexChangeFmtType.unlock();
            m_iwssflowPort = WsManager::getInstance()->getSessionPort(m_resID);
            Sleep(20);
            continue;
        }
        yuvFrameBuf* pYuvFrameBuf = this->getYuvFrameBufPtr();
        if (NULL == pYuvFrameBuf) {
            mutexChangeFmtType.unlock();
            MSP_LOG_WARNING << "SendWssflow videoRender is NULL";
            Sleep(20);
            continue;
        }
        ImageWrapper* m_imagePic = pYuvFrameBuf->peek_picbuf();
        if (NULL == m_imagePic)
        {
            mutexChangeFmtType.unlock();
            Sleep(20);
            continue;
        }
        if ((NULL == m_imagePic->_rawdata) || (true != m_imagePic->done))
        {
            mutexChangeFmtType.unlock();
            m_iWssflowReadFailCount %= MAX_WSSFLOW_SLICE;
            if (0 == m_iWssflowReadFailCount++) {
                MSP_LOG_WARNING << "SendWssflow Failed to consume picbuf due to empty buffer for cid:" << m_resID;
            }
            Sleep(20);
            continue;
        }

        if (m_imagePic->m_bImageValidFlag)
        {
            int sendingNums = WsManager::getInstance()->getHasSendingPacketsCount(m_iwssflowPort);
			if (1 > sendingNums) {
                if (iWidth != m_imagePic->w || iHeight != m_imagePic->h) {
                    MSP_LOG_INFO << "SendWssflow Fmt Changed, Start!";
                    Sleep(200);
                    MSP_LOG_INFO << "SendWssflow Fmt Changed, old width:height=" << iWidth << ":" << iHeight << ", new width:height=" << m_imagePic->w << ":" << m_imagePic->h;
                    iWidth = m_imagePic->w;
                    iHeight = m_imagePic->h;
                }
                m_iWssflowSendCount %= MAX_WSSFLOW_SLICE;
                if (0 == m_iWssflowSendCount++) {
                    MSP_LOG_INFO << "SendWssflow " << MAX_WSSFLOW_SLICE << " frames cid:" << m_resID;
                }
                WsManager::getInstance()->sendFlow(m_iwssflowPort, m_imagePic->_rawdata, (m_imagePic->w) * (m_imagePic->h) * 3 / 2);// + sizeof(int) * 6
            }
            else {
                m_iWssflowDiscardStatistic %= MAX_WSSFLOW_SLICE;
                if (0 == m_iWssflowDiscardStatistic++) {
                    MSP_LOG_INFO << "SendWssflow has " << MAX_WSSFLOW_SLICE << " frames data not send over. cid=" << m_resID;
                }
            }
            pYuvFrameBuf->release_picbuf();
            mutexChangeFmtType.unlock();
            Sleep(20);
        }
        else
        {
            pYuvFrameBuf->release_picbuf();
            mutexChangeFmtType.unlock();
            MSP_LOG_WARNING << "SendWssflow--->[Video] Current video image is invalid for cid:" << m_resID;
        }
    }
}

void PushflowRenderPlayer::setFmtType(std::string fmtType, int width, int height)
{
    boost::mutex::scoped_lock guard(mutexOneFramePlay);
    yuvFrameBuf* pYuvFrameBuf = m_pYuvFrameBuf;
    int sendingNums = 0, iWaitWssflowSendCount = 0;

    mutexChangeFmtType.lock();
    m_bStopFlag = true;

    sendingNums = WsManager::getInstance()->getHasSendingPacketsCount(m_iwssflowPort);
    while (0 < sendingNums && iWaitWssflowSendCount++ < 400) {
        Sleep(5);
        sendingNums = WsManager::getInstance()->getHasSendingPacketsCount(m_iwssflowPort);
    }
    MSP_LOG_INFO << "setFmtType in_Width:in_Height=" << width << ":" << height;
    if (m_bIsHDVideoMode && (1280 > width || 720 > height)) {
        if (width * 720 > height * 1280) {
            height = height * 1280 / width;
            width = 1280;
        }else {
            width = width * 720 / height;
            height = 720;
        }
    }
    m_pYuvFrameBuf = new yuvFrameBuf();
    MSP_LOG_INFO << "setFmtType old_Width:old_Height=" << m_fmtWidth << ":" << m_fmtHeight << ", wssflow has " << sendingNums << " not send over.";
	
    int iWidth = width > 2560 ? 2560 : width;
	int iHeight = height > 1440 ? 1440 : height;

   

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
    boost::thread wsThread([&](void* obj) {
        releaseYuvFrameBuf(obj);
        }, pYuvFrameBuf);
    wsThread.detach();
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

void PushflowRenderPlayer::WriteWssflow(YuvFrame* frame, int type, bool bProduceFrame)
{
    // 快照当前输出格式与缓存指针：
    // setFmtType() 可在解析度切换（如 720P->1080P/2K）时并发修改
    // m_fmtWidth/m_fmtHeight/m_pYuvFrameBuf。若本函数多次读取这些字段，
    // 可能出现 rgblen 按旧尺寸计算、而缩放又按新尺寸写入，
    // 导致 wrapper->_rawdata 越界、并下发头尾不匹配的损坏帧
    // （色彩错位 + 黑条滚动）。故在入口一次性快照，全函数只用快照值。
    yuvFrameBuf* pFrameBuf = NULL;
    int fmtW = 0;
    int fmtH = 0;
    {
        mutexChangeFmtType.lock();
        pFrameBuf = m_pYuvFrameBuf;
        fmtW = m_fmtWidth;
        fmtH = m_fmtHeight;
        mutexChangeFmtType.unlock();
    }
    if (NULL == pFrameBuf || 0 == fmtW || 0 == fmtH) {
        return;
    }
    if (!bProduceFrame) {
        // 本地摄像头有流时，输出节奏已由本地帧驱动；远端帧仅刷新缓存，不再产帧/发送
        StoreLastRemoteYuv(frame);
        return;
    }
    YuvFrame* pFrame = frame;
    YuvFrame yuvFrame = {0};
	int yuvYLen = fmtW * fmtH;
	int yuvULen = fmtW * fmtH / 4;
	int yuvVLen = fmtW * fmtH / 4;
    int intSize = sizeof(int);
    int rgblen = fmtW * fmtH * 3 / 2;// +intSize * 6;
    uint8_t* buf = NULL;
    bool needAttachOnOutput = false;
    int attachWidth = 0;
    int attachHeight = 0;
    int attachX = 0;
    int attachY = 0;
    uint8_t* attachBuffer = NULL;
    //-- 使用缓存存储视频帧数据，保证MS过滤器性能
    mutexChangeFmtType.lock();
	ImageWrapper* wrapper = pFrameBuf->alloc_picbuf(rgblen);
    mutexChangeFmtType.unlock();
	if (wrapper == NULL)
	{
		m_iWssflowWriteFailCount %= MAX_WSSFLOW_SLICE;
		if (0 == m_iWssflowWriteFailCount++) {
			MSP_LOG_INFO << "PushflowRenderPlayer::WriteWssflow, produce picbuf fail due to full, cid:" << m_resID << " for lengh:" << rgblen;
		}
		return;
	}
    wrapper->done = false;//！！！防止消费者提前画图
    wrapper->w = fmtW;
    wrapper->h = fmtH;
    if (NULL != m_pLastYuvData) {//本地有摄像头，且数据已经收到过
        if (1 == type) {//当前为本地摄像头数据，整合本摄像头的数据到对端视频画面中
            buf = m_pLastYuvData;
            int* pWidth = (int*)buf;
            buf += intSize;
            int* pHeight = (int*)buf;
            buf += intSize;
            if (*pWidth == 0 || *pHeight == 0) {//如果对端没有摄像头，没有LastYuvData，需要初始化远端摄像头画面显示本地摄像头
                MSP_LOG_INFO << "create empty m_pLastYuvData cid:" << m_resID;
                unsigned char iValue128 = 128;
                *pWidth = fmtW;
                *pHeight = fmtH;
                memset(buf, 0, fmtW * fmtH);
                buf += fmtW * fmtH;
                memset(buf, 128, fmtW * fmtH / 4);
                buf += fmtW * fmtH / 4;
                memset(buf, 128, fmtW * fmtH / 4);
            }

            int targetWidth = fmtW / 3;
            int targetHeight = fmtH / 3;
            if (targetWidth <= 0) {
                targetWidth = fmtW;
            }
            if (targetHeight <= 0) {
                targetHeight = fmtH;
            }
            targetWidth -= targetWidth % 4;
            targetHeight -= targetHeight % 4;
            if (targetWidth <= 0) {
                targetWidth = 4;
            }
            if (targetHeight <= 0) {
                targetHeight = 4;
            }
            int iWidth = targetWidth;
            int iHeight = targetHeight;
            if (0 != frame->w && 0 != frame->h) {
                long long expectHeight = (long long)iWidth * frame->h / frame->w;
                iHeight = (int)expectHeight;
            }
            if (iHeight <= 0) {
                iHeight = targetHeight;
            }
            iHeight -= iHeight % 4;
            if (iHeight <= 0) {
                iHeight = 4;
            }
            if (iHeight > targetHeight) {
                iHeight = targetHeight;
                if (0 != frame->h) {
                    long long expectWidth = (long long)iHeight * frame->w / frame->h;
                    iWidth = (int)expectWidth;
                }
            }
            iWidth -= iWidth % 4;
            if (iWidth <= 0) {
                iWidth = 4;
            }
            if (iWidth > targetWidth) {
                iWidth = targetWidth;
            }
            //将本地摄像头视频画面缩小到iWidth * iHeight并存入m_pLastLocalYuvData，防止m_pLastLocalYuvData存储不下缩小后的数据。
            if (!RenderUtil::static_ScalerVideoFrame(frame, m_pLastLocalYuvData + intSize + intSize, iWidth, iHeight)) {
                wrapper->m_bImageValidFlag = false;
                wrapper->done = true;   //！！！通知消费者可以画了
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
            attachWidth = iWidth;
            attachHeight = iHeight;
            attachBuffer = buf;
            attachX = fmtW - attachWidth;
            attachY = fmtH - attachHeight;
            if (attachX < 0) {
                attachX = 0;
            }
            if (attachY < 0) {
                attachY = 0;
            }
            if (attachWidth > 0 && attachHeight > 0 && attachWidth <= fmtW && attachHeight <= fmtH) {
                needAttachOnOutput = true;
            }
            yuvFrame.w = *pWidth;
            yuvFrame.h = *pHeight;
            buf = m_pLastYuvData + intSize + intSize;
            yuvFrame.planes[0] = buf;
            yuvFrame.planes[1] = buf + (*pWidth) * (*pHeight);
            yuvFrame.planes[2] = buf + (*pWidth) * (*pHeight) * 5 / 4;
            yuvFrame.strides[0] = yuvFrame.w;
            yuvFrame.strides[1] = yuvFrame.w / 2;
            yuvFrame.strides[2] = yuvFrame.w / 2;
            pFrame = &yuvFrame;
        }
        else if(0 == type){//接收到对端摄像头数据，整合本摄像头的数据到对端视频画面中
            buf = m_pLastLocalYuvData;
            int* pWidth = (int*)buf;
            buf += intSize;
            int* pHeight = (int*)buf;
            buf += intSize;
            int iWidth = *pWidth;
            int iHeight = *pHeight;
            if (iWidth > 0 && iHeight > 0 && iWidth <= fmtW && iHeight <= fmtH) {
                attachWidth = iWidth;
                attachHeight = iHeight;
                attachBuffer = buf;
                attachX = fmtW - attachWidth;
                attachY = fmtH - attachHeight;
                if (attachX < 0) {
                    attachX = 0;
                }
                if (attachY < 0) {
                    attachY = 0;
                }
                needAttachOnOutput = true;
            }
        }
    }

	if ((fmtW != pFrame->w) || (fmtH != pFrame->h)) { //视频源数据宽高和目标不一致，需要转换
        if (!m_videoResizeMode) {  //0 自适应 1 平铺
            //concertYuv
            TDTech_resizeYUV(pFrame->w, pFrame->h, fmtW, fmtH, pFrame, wrapper->_rawdata);

        }else {
            if (!RenderUtil::static_ScalerVideoFrame(pFrame, wrapper->_rawdata, fmtW, fmtH)) {
                //MSP_LOG_INFO << "------------------- " << __FUNCTION__;
                wrapper->m_bImageValidFlag = false;
                wrapper->done = true;   //！！！通知消费者可以画了
                MSP_LOG_INFO << "PushflowRenderPlayer::WriteWssflow 2, ms_video_scalercontext_convert fail, type=" << type << ", src_w:" << pFrame->w << ",src_h:" << pFrame->h << ";  dst_w:" << fmtW << ",dst_h:" << fmtH << ", cid:" << m_resID << " yuv data lengh:" << rgblen;
                return;
            }
        }     
    }

    else {
        //使用memcpy拷贝
        buf = wrapper->_rawdata;
        //y
        if ((pFrame->strides[0] > 0 ? pFrame->strides[0] : pFrame->w) == pFrame->w) {
            eSDK_MEMCPY(buf, yuvYLen, pFrame->planes[0], yuvYLen);
        } else {
            int sY = (pFrame->strides[0] > 0) ? pFrame->strides[0] : pFrame->w;
            for (int r = 0; r < pFrame->h; ++r) {
                memcpy(buf + r * pFrame->w, pFrame->planes[0] + r * sY, pFrame->w);
            }
        }
        buf += yuvYLen;
        //u
        if ((pFrame->strides[1] > 0 ? pFrame->strides[1] : (pFrame->w / 2)) == (pFrame->w / 2)) {
            eSDK_MEMCPY(buf, yuvULen, pFrame->planes[1], yuvULen);
        } else {
            int sU = (pFrame->strides[1] > 0) ? pFrame->strides[1] : (pFrame->w / 2);
            int uvW = pFrame->w / 2;
            int uvH = pFrame->h / 2;
            for (int r = 0; r < uvH; ++r) {
                memcpy(buf + r * uvW, pFrame->planes[1] + r * sU, uvW);
            }
        }
        buf += yuvULen;
        //v
        if ((pFrame->strides[2] > 0 ? pFrame->strides[2] : (pFrame->w / 2)) == (pFrame->w / 2)) {
            eSDK_MEMCPY(buf, yuvVLen, pFrame->planes[2], yuvVLen);
        } else {
            int sV = (pFrame->strides[2] > 0) ? pFrame->strides[2] : (pFrame->w / 2);
            int uvW = pFrame->w / 2;
            int uvH = pFrame->h / 2;
            for (int r = 0; r < uvH; ++r) {
                memcpy(buf + r * uvW, pFrame->planes[2] + r * sV, uvW);
            }
        }
    }

    if (needAttachOnOutput && NULL != attachBuffer) {
        if (attachX + attachWidth <= fmtW && attachY + attachHeight <= fmtH) {
            YuvFrame outputFrame = { 0 };
            outputFrame.w = fmtW;
            outputFrame.h = fmtH;
            outputFrame.planes[0] = wrapper->_rawdata;
            outputFrame.planes[1] = wrapper->_rawdata + yuvYLen;
            outputFrame.planes[2] = wrapper->_rawdata + yuvYLen + yuvULen;
            outputFrame.strides[0] = outputFrame.w;
            outputFrame.strides[1] = outputFrame.w / 2;
            outputFrame.strides[2] = outputFrame.w / 2;
            CoverAttachYUV(&outputFrame, attachBuffer, attachX, attachY, attachWidth, attachHeight);
        }
        else {
            MSP_LOG_WARNING << "PushflowRenderPlayer::WriteWssflow overlay position invalid, overlay("
                << attachWidth << "x" << attachHeight << ") window(" << fmtW << "x" << fmtH << ")";
        }
    }
	wrapper->done = true;   //！！！通知消费者可以画了
	wrapper->m_bImageValidFlag = true;
    mutexChangeFmtType.lock();
	pFrameBuf->stat_produced++;
    mutexChangeFmtType.unlock();
    if ((NULL != m_pLastYuvData) && (0 == type)) {
        StoreLastRemoteYuv(frame); // 缓存最后一帧远端图像，供本地帧合成时作底图
    }
}

void PushflowRenderPlayer::StoreLastRemoteYuv(YuvFrame* frame)
{
    if (NULL == m_pLastYuvData || NULL == frame) {
        return;
    }
    int intSize = sizeof(int);
    uint8_t* buf = m_pLastYuvData;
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
    if ((frame->strides[0] > 0 ? frame->strides[0] : frame->w) == frame->w) {
        eSDK_MEMCPY(buf, iDateLen, frame->planes[0], iDateLen);
    } else {
        int sY = (frame->strides[0] > 0) ? frame->strides[0] : frame->w;
        for (int r = 0; r < frame->h; ++r) {
            memcpy(buf + r * frame->w, frame->planes[0] + r * sY, frame->w);
        }
    }
    buf += iDateLen;
    iDateLen /= 4;
    //u
    if ((frame->strides[1] > 0 ? frame->strides[1] : (frame->w / 2)) == (frame->w / 2)) {
        eSDK_MEMCPY(buf, iDateLen, frame->planes[1], iDateLen);
    } else {
        int sU = (frame->strides[1] > 0) ? frame->strides[1] : (frame->w / 2);
        int uvW = frame->w / 2;
        int uvH = frame->h / 2;
        for (int r = 0; r < uvH; ++r) {
            memcpy(buf + r * uvW, frame->planes[1] + r * sU, uvW);
        }
    }
    buf += iDateLen;
    //v
    if ((frame->strides[2] > 0 ? frame->strides[2] : (frame->w / 2)) == (frame->w / 2)) {
        eSDK_MEMCPY(buf, iDateLen, frame->planes[2], iDateLen);
    } else {
        int sV = (frame->strides[2] > 0) ? frame->strides[2] : (frame->w / 2);
        int uvW = frame->w / 2;
        int uvH = frame->h / 2;
        for (int r = 0; r < uvH; ++r) {
            memcpy(buf + r * uvW, frame->planes[2] + r * sV, uvW);
        }
    }
}


yuvFrameBuf* PushflowRenderPlayer::getYuvFrameBufPtr()
{
    return m_pYuvFrameBuf;
}