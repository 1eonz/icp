//
// Created by p00451414 on 2019/7/11.
//

#ifndef ESDK_MSP_CRASHDUMPER_H
#define ESDK_MSP_CRASHDUMPER_H
#pragma once
#define WIN32_LEAN_AND_MEAN
#include <Windows.h>
#include <string>

void InitCrashDumper(const std::string &);

// V1121.09(P1-4): 挂死(非崩溃)时主动写 dump，便于离线分析阻塞栈
void WriteHangDump(const std::string &reason);

LONG WINAPI MSPCatchDllFilter(PEXCEPTION_POINTERS pExceptionPointers);

#endif //ESDK_MSP_CRASHDUMPER_H
