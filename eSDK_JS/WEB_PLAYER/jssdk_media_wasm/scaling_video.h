#pragma once

#ifndef WASM_MODULE_SCALING_VIDEO_H_
#define WASM_MODULE_SCALING_VIDEO_H_

extern "C" {
#include <libavutil/frame.h>
#include <libavutil/imgutils.h>
#include <libswscale/swscale.h>
};

AVFrame* scale_frame(AVFrame *src_frame, int src_width, int src_height, int dst_width, int dst_height);
#endif