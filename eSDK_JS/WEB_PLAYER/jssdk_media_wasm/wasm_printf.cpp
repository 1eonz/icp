#include "wasm_printf.h"
#include <iostream>
#include <chrono>
#include <iomanip>
#include <ctime>

// 定义一个全局变量来控制是否打印日志
bool VIDEO_LOG_ENABLED_FLAG = false;
bool AUDIO_LOG_ENABLED_FLAG = false;
bool TIMEING_LOG_ENABLED_FLAG = false;

void printCurrentTime(const char* data) {
	auto now = std::chrono::system_clock::now();

	auto now_time_t = std::chrono::system_clock::to_time_t(now);

	auto now_us = std::chrono::duration_cast<std::chrono::microseconds>(now.time_since_epoch()) % 1000000;

	std::tm local_tm = *std::localtime(&now_time_t);

	std::cout << std::put_time(&local_tm, "%Y-%m-%d %H:%M:%S");

	std::cout << "." << std::setw(6) << std::setfill('0') << now_us.count() <<" "<< data << std::endl;
}
void my_vprintf(int log_enabled, const char *format, va_list args)
{
    if (log_enabled)
    {
        vprintf(format, args); // 使用vprintf需要FILE*类型的第一个参数，这里使用stdout
    }
}

void my_printf(int log_enabled, const char *format, ...)
{
    va_list args;
    va_start(args, format);
    my_vprintf(log_enabled, format, args);
    va_end(args);
}

void audio_wasm_printf(const char *format, ...)
{
    va_list args;
    va_start(args, format);
    my_vprintf(AUDIO_LOG_ENABLED_FLAG, format, args);
    va_end(args);
}

void video_wasm_printf(const char *format, ...)
{
    va_list args;
    va_start(args, format);
    my_vprintf(VIDEO_LOG_ENABLED_FLAG, format, args);
    va_end(args);
}

void timing_wasm_printf(const char *format, ...)
{
    if (TIMEING_LOG_ENABLED_FLAG)
    {
        va_list args;
        va_start(args, format);
        clock_t now; // 使用clock_t类型的变量来存储当前处理器时间
        // 获取当前处理器时间
        now = clock();

        // 先按照传入的格式打印信息
        vprintf(format, args);

        // 打印处理器时间信息
        printf(" [%.2f ms consuming]\n", now / (double)CLOCKS_PER_SEC * 1000.0);

        va_end(args);
    }
}

// 用于控制是否打印日志的函数
void set_video_log_enabled(bool enabled)
{
    VIDEO_LOG_ENABLED_FLAG = enabled;
}

// 用于控制是否打印日志的函数
void set_audio_log_enabled(bool enabled)
{
    AUDIO_LOG_ENABLED_FLAG = enabled;
}

// 用于控制是否打印日志的函数
void set_timing_log_enabled(bool enabled)
{
    TIMEING_LOG_ENABLED_FLAG = enabled;
}