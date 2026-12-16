#include "scaling_video.h"

int LAST_DST_WIDTH = 0;
int LAST_DST_HEIGHT = 0;

struct SwsContext *SWS_CTX;

AVFrame *scale_frame(AVFrame *src_frame, int src_width, int src_height, int dst_width, int dst_height)
{
    int ret;
    // 分配缩放后的帧
    AVFrame *dst_frame = av_frame_alloc();
    if (!dst_frame)
    {
        return NULL;
    }

    // 设置目标帧的宽度和高度
    dst_frame->width = dst_width;
    dst_frame->height = dst_height;

    // 分配图像缓冲区
    ret = av_image_alloc(dst_frame->data, dst_frame->linesize, dst_width, dst_height, (AVPixelFormat)src_frame->format, 1);
    if (ret < 0)
    {
        av_frame_free(&dst_frame);
        return NULL;
    }
    printf("av_image_alloc done with ret = %d\n", ret);


    // 当dst_width或dst_height 变化时才创建一个转换上下文
    if (SWS_CTX == NULL || dst_width != LAST_DST_WIDTH || dst_height != LAST_DST_HEIGHT)
    {
        if (SWS_CTX != NULL) {
            sws_freeContext(SWS_CTX);
        }
        SWS_CTX = sws_getContext(src_width, src_height, (AVPixelFormat)src_frame->format, dst_width, dst_height, (AVPixelFormat)src_frame->format, SWS_BILINEAR, NULL, NULL, NULL);
        if (!SWS_CTX)
        {
            av_freep(&dst_frame->data[0]);
            av_frame_free(&dst_frame);
            return NULL;
        }
        printf("sws_getContext done\n");
        LAST_DST_WIDTH = dst_width;
        LAST_DST_HEIGHT = dst_height;
    }

    // 执行缩放
    sws_scale(SWS_CTX, (const uint8_t *const *)src_frame->data, src_frame->linesize, 0, src_height, dst_frame->data, dst_frame->linesize);
    dst_frame->format = src_frame->format;
    printf("sws_scale done with dst_frame->format = %d\n", dst_frame->format);

    printf("sws_freeContext done\n");

    return dst_frame;
}

// 创建一个转换上下文
SwsContext *create_swsContext(AVFrame *src_frame, int src_width, int src_height, int dst_width, int dst_height)
{
    struct SwsContext *sws_ctx = sws_getContext(src_width, src_height, (AVPixelFormat)src_frame->format, dst_width, dst_height, (AVPixelFormat)src_frame->format, SWS_BILINEAR, NULL, NULL, NULL);
    if (!sws_ctx)
    {
        av_freep(&src_frame->data[0]);
        av_frame_free(&src_frame);
        return NULL;
    }
    printf("sws_getContext done\n");
    return sws_ctx;
}
