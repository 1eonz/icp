#pragma once

#ifndef WASM_MODULE_PRINTF_H_
#define WASM_MODULE_PRINTF_H_

extern "C" {
#include <stdio.h>
#include <time.h>
#include <stdarg.h> 
};


// 定义日志范围的枚举
typedef enum {
    AUDIO_LOG = 101,
    VIDEO_LOG = 102,
    TIMING_LOG = 103
} LogScope;

void audio_wasm_printf(const char *format, ...);
void video_wasm_printf(const char *format, ...);
void timing_wasm_printf(const char *format, ...);
void set_video_log_enabled(bool enabled);
void set_audio_log_enabled(bool enabled);
void set_timing_log_enabled(bool enabled);
void printCurrentTime(const char* data);
#endif