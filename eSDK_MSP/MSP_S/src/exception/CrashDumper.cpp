//
// Created by p00451414 on 2019/7/11.
//

#include "CrashDumper.h"
#include <stdint.h>

#include "boost/filesystem.hpp"
#include <sstream>
#include <fstream>
#include <time.h>
#include <WinSock2.h>
#include "DbgHelp.h"

#pragma comment(lib, "dbghelp.lib")

#include <mmsystem.h>
#include <iomanip>
#include <tchar.h>

#pragma comment(lib, "winmm.lib")

#ifdef WIN32
#define UBP_SAFE_MEMSET_S(BUFFER, CHAR, SIZE)\
    SecureZeroMemory(BUFFER,SIZE);
#else
#define UBP_SAFE_MEMSET_S(BUFFER,CHAR,SIZE)\
    memset_s(BUFFER,SIZE,CHAR,SIZE);
#endif

#ifdef WIN32
#define UBP_SAFE_MEMCPY_S(BUFFER, SRC, SIZE)\
    memcpy_s(BUFFER,SIZE,SRC,SIZE);
#else
#define UBP_SAFE_MEMCPY_S(BUFFER,SRC,SIZE)\
    memcpy_s(BUFFER,SIZE,SRC,SIZE);
#endif

namespace fs = boost::filesystem;
std::string DUMP_PATH = "./log/%s/dump";
std::string LOG_PATH = "./log/%s/crashlog";
char dumpFilePath[90] = "";
char dumpLogPath[90] = "";
char *TAG_NAME = new char[1024]{"MSP"};
const std::string SLASH = "/";
const unsigned int MAX_CALLSTACK_NUM = 126;
const unsigned int MAX_ERR_INFO = 128;
const unsigned int MAX_EXPNAME_LENGTH = 512;

#define COLFORMAT(value) std::setw(MODULE_LIST_COL_WIDTH)<<std::setiosflags(std::ios_base::left)<<std::setbase(16)<<value

bool Unicode2Ansi(const std::wstring &in, std::string &out) {
    char buffer[1024];
    UBP_SAFE_MEMSET_S(buffer, 0, sizeof(buffer));

    int ret = 0;
    ret = WideCharToMultiByte(CP_ACP, 0, in.c_str(), in.length(), buffer, sizeof(buffer), NULL, NULL);
    if (ret == 0) {
        return false;
    }

    out = buffer;
    return true;
}

std::string CreateLogFileName() {
    std::stringstream ss;
    ss << dumpLogPath + SLASH + TAG_NAME;

    struct timeval struTimeVal{};
    struct tm timeInfo{};
    time_t rawTime;
    unsigned int milliSeconds = timeGetTime();
    struTimeVal.tv_sec = milliSeconds / 1000;
    struTimeVal.tv_usec = milliSeconds % 1000;
    int milli = struTimeVal.tv_usec;
    char buffer[80] = "";
    char currentTime[90] = "";

    time(&rawTime);
    localtime_s(&timeInfo, &rawTime);
    strftime(buffer, 80, "%Y-%m-%d_%H-%M-%S", &timeInfo);
    _snprintf_s(currentTime, sizeof(currentTime) - 1, "_%s.%3d", buffer, milli);
    ss << currentTime;

    ss << ".log";
    return ss.str();
}

std::string CreateDumpFileName() {
    std::stringstream ss;
    ss << dumpFilePath + SLASH + TAG_NAME;


    struct timeval struTimeVal{};
    struct tm timeInfo{};
    time_t rawTime;
    unsigned int milliSeconds = timeGetTime();
    struTimeVal.tv_sec = milliSeconds / 1000;
    struTimeVal.tv_usec = milliSeconds % 1000;
    int milli = struTimeVal.tv_usec;
    char buffer[80] = "";
    char currentTime[90] = "";

    time(&rawTime);
    localtime_s(&timeInfo, &rawTime);
    strftime(buffer, 80, "%Y-%m-%d_%H-%M-%S", &timeInfo);
    _snprintf_s(currentTime, sizeof(currentTime) - 1, "_%s.%3d", buffer, milli);
    ss << currentTime;

    ss << ".dmp";
    return ss.str();
}

void WriteMiniDump(EXCEPTION_POINTERS *exceptionInfo) {

    if (nullptr == exceptionInfo) {
        return;
    }
    std::string dumpFileName = CreateDumpFileName();
    HANDLE file = CreateFileA(dumpFileName.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL,
            nullptr);
    if (nullptr == file || INVALID_HANDLE_VALUE == file) {
        return;
    }

    MINIDUMP_EXCEPTION_INFORMATION info;
    info.ThreadId = GetCurrentThreadId();
    info.ExceptionPointers = exceptionInfo;
    info.ClientPointers = FALSE;

    MINIDUMP_CALLBACK_INFORMATION miniDump;
    miniDump.CallbackRoutine = nullptr;
    miniDump.CallbackParam = nullptr;

    BOOL writeDump = MiniDumpWriteDump(GetCurrentProcess(), GetCurrentProcessId(), file,
            (MINIDUMP_TYPE) (MiniDumpNormal | MiniDumpWithHandleData | MiniDumpWithUnloadedModules |
                    MiniDumpWithIndirectlyReferencedMemory | MiniDumpWithProcessThreadData | MiniDumpScanMemory |
                    MiniDumpWithThreadInfo), &info, nullptr,
            &miniDump);
    CloseHandle(file);
    if (!writeDump) {
        return;
    }
}

// V1121.09(P1-4): 进程挂死(无异常)时主动生成 dump，包含句柄与全部线程信息
void WriteHangDump(const std::string &reason) {
    std::string dumpFileName = CreateDumpFileName();
    HANDLE file = CreateFileA(dumpFileName.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS,
            FILE_ATTRIBUTE_NORMAL, nullptr);
    if (nullptr == file || INVALID_HANDLE_VALUE == file) {
        return;
    }
    MINIDUMP_TYPE dumpType = (MINIDUMP_TYPE)(MiniDumpNormal | MiniDumpWithHandleData
            | MiniDumpWithUnloadedModules | MiniDumpWithProcessThreadData | MiniDumpWithThreadInfo);
    MiniDumpWriteDump(GetCurrentProcess(), GetCurrentProcessId(), file, dumpType, nullptr, nullptr, nullptr);
    CloseHandle(file);

    std::ofstream ofs;
    ofs.open(CreateLogFileName().c_str());
    ofs << "Hang dump written, reason: " << reason << std::endl;
    ofs << "Dump file: " << dumpFileName << std::endl;
    ofs.close();
}

BOOL __stdcall readMemProc(HANDLE process, DWORD64 baseAddress, PVOID buffer, DWORD size,
                           LPDWORD numberOfBytesRead) {
    SIZE_T sizeT = 0;
    BOOL ret = ReadProcessMemory(process, (LPCVOID) (intptr_t) ((DWORD) baseAddress), buffer, size, &sizeT);
    *numberOfBytesRead = (uint32_t) sizeT;
    return ret;
}


bool GetLogicalAddress(PVOID addr, PTSTR module, DWORD len, DWORD &section, DWORD &offset) {
    MEMORY_BASIC_INFORMATION memBasinfo;
    if (!VirtualQuery(addr, &memBasinfo, sizeof(memBasinfo))) {
        return false;
    }

    auto mod = (intptr_t) memBasinfo.AllocationBase;
    HMODULE tmpModPtr = 0;
    if (!GetModuleFileName(tmpModPtr + mod, module, len)) {
        return false;
    }

    PIMAGE_DOS_HEADER pimagePtr = 0;
    auto dosHdr = pimagePtr + mod;
	PIMAGE_NT_HEADERS  tmp = 0;
    if (dosHdr != nullptr) {
        auto ntHdr = static_cast<PIMAGE_NT_HEADERS>((tmp + dosHdr->e_lfanew+ mod));
        if (ntHdr != nullptr) {
            PIMAGE_SECTION_HEADER sectionHdr = IMAGE_FIRST_SECTION(ntHdr);
            DWORD rva = (intptr_t) addr - mod;

            for (unsigned int i = 0; i < ntHdr->FileHeader.NumberOfSections; ++i, ++sectionHdr) {
                DWORD sectionStart = sectionHdr->VirtualAddress;
                DWORD sectionEnd = sectionStart + (max(sectionHdr->SizeOfRawData, sectionHdr->Misc.VirtualSize));
                if ((rva >= sectionStart) && (rva <= sectionEnd)) {
                    section = i + 1;
                    offset = rva - sectionStart;
                    return true;
                }
            }
        }
    }

    return false;
}

void WriteStackInfo(CONTEXT *pcontext, std::ofstream &ofs) {

    if (nullptr == pcontext) {
        return;
    }

    ofs << "Call Stack Info:" << std::endl;

    STACKFRAME64 stackFrame;
    uint32_t imageFileType;

    auto context = *(pcontext);
    UBP_SAFE_MEMSET_S(&stackFrame, 0, sizeof(STACKFRAME64))
#ifdef _M_IX86
    imageFileType = IMAGE_FILE_MACHINE_I386;
    stackFrame.AddrPC.Offset = context.Eip;
    stackFrame.AddrFrame.Offset = context.Ebp;
    stackFrame.AddrStack.Offset = context.Esp;
#elif _M_X64
    imageFileType = IMAGE_FILE_MACHINE_AMD64;
    stackFrame.AddrPC.Offset = context.Rip;
    stackFrame.AddrFrame.Offset = context.Rsp;
    stackFrame.AddrStack.Offset = context.Rsp;
#elif _M_IA64
    imageFileType = IMAGE_FILE_MACHINE_IA64;
    stackFrame.AddrPC.Offset = context.StIIP;
    stackFrame.AddrFrame.Offset = context.IntSp;
    stackFrame.AddrStack.Offset = context.IntSp;
    stackFrame.AddrBStore.Offset = context.RsBSP;
    stackFrame.AddrBStore.Mode = AddrModeFlat;
#endif
    stackFrame.AddrPC.Mode = AddrModeFlat;
    stackFrame.AddrFrame.Mode = AddrModeFlat;
    stackFrame.AddrStack.Mode = AddrModeFlat;


    unsigned int callStackEntriesNum = 1;
    do {
        if (!StackWalk64(imageFileType, GetCurrentProcess(), GetCurrentThread(), &stackFrame, &context, readMemProc,
                SymFunctionTableAccess64, SymGetModuleBase64, nullptr)) {
            break;
        }
        auto offset = (DWORD) stackFrame.AddrPC.Offset;
        auto frame = (DWORD) stackFrame.AddrFrame.Offset;
        ofs << "Addr: " << std::setw(8) << std::setbase(16) << std::setfill('0') << offset
                << " Frame: " << std::setw(8) << std::setbase(16) << std::setfill('0') << frame;

        ++callStackEntriesNum;
        if (MAX_CALLSTACK_NUM < callStackEntriesNum) {
            break;
        }

        if (0 != offset) {
            TCHAR szModule[MAX_PATH] = _T("");
            DWORD section = 0;
            DWORD offset2module = 0;
			char* tmp = nullptr;
			void* tmoVoid = tmp + offset;
            if (GetLogicalAddress(tmoVoid, (PTSTR) szModule, sizeof(szModule), section, offset2module)) {
                ofs << " Module: " << szModule
                        << " Section: " << std::setw(2) << std::setbase(16) << std::setfill('0') << section
                        << " Offset: " << std::setw(8) << std::setbase(16) << std::setfill('0') << offset2module
                        << std::endl;
            }
        }
        if (stackFrame.AddrPC.Offset == stackFrame.AddrReturn.Offset) {
            break;
        }
    } while (0 != stackFrame.AddrFrame.Offset);
    return;
}

std::string GetExceptionTypeInfo(EXCEPTION_POINTERS *exceptionInfo) {
    if (nullptr == exceptionInfo) {
        return "";
    }
    std::string errInfo;
#define EXCEPTIONCASE(x) case EXCEPTION_##x: {errInfo = #x; break;}
    switch (exceptionInfo->ExceptionRecord->ExceptionCode) {
        EXCEPTIONCASE(ACCESS_VIOLATION)
        EXCEPTIONCASE(DATATYPE_MISALIGNMENT)
        EXCEPTIONCASE(BREAKPOINT)
        EXCEPTIONCASE(SINGLE_STEP)
        EXCEPTIONCASE(ARRAY_BOUNDS_EXCEEDED)
        EXCEPTIONCASE(FLT_DENORMAL_OPERAND)
        EXCEPTIONCASE(FLT_DIVIDE_BY_ZERO)
        EXCEPTIONCASE(FLT_INEXACT_RESULT)
        EXCEPTIONCASE(FLT_INVALID_OPERATION)
        EXCEPTIONCASE(FLT_OVERFLOW)
        EXCEPTIONCASE(FLT_STACK_CHECK)
        EXCEPTIONCASE(FLT_UNDERFLOW)
        EXCEPTIONCASE(INT_DIVIDE_BY_ZERO)
        EXCEPTIONCASE(INT_OVERFLOW)
        EXCEPTIONCASE(PRIV_INSTRUCTION)
        EXCEPTIONCASE(IN_PAGE_ERROR)
        EXCEPTIONCASE(ILLEGAL_INSTRUCTION)
        EXCEPTIONCASE(NONCONTINUABLE_EXCEPTION)
        EXCEPTIONCASE(STACK_OVERFLOW)
        EXCEPTIONCASE(INVALID_DISPOSITION)
        EXCEPTIONCASE(GUARD_PAGE)
        EXCEPTIONCASE(INVALID_HANDLE)
        default:
            break;
    }

    if (errInfo.empty()) {
        TCHAR buffer[MAX_EXPNAME_LENGTH] = {0};

        if (!FormatMessageW(FORMAT_MESSAGE_IGNORE_INSERTS | FORMAT_MESSAGE_FROM_HMODULE,
                GetModuleHandleW((LPCWSTR) _T("NTDLL.DLL")), exceptionInfo->ExceptionRecord->ExceptionCode, 0,
                (LPWSTR) buffer, sizeof(buffer), 0)) {
            errInfo = "Unkonwn exception";
        } else {
            errInfo = buffer;
        }
        return errInfo;
    } else {
        return errInfo;
    }
}

void WriteExceptionInfo(EXCEPTION_POINTERS *exceptionInfo, std::ofstream &ofs) {

    if (nullptr == exceptionInfo) {
        return;
    }
    SYSTEMTIME systemTime;
    GetLocalTime(&systemTime);
    TCHAR errAddr[MAX_ERR_INFO];
    TCHAR errCode[MAX_ERR_INFO];

    TCHAR faultModule[MAX_PATH];
    DWORD section, offset;

    if (!GetLogicalAddress(exceptionInfo->ExceptionRecord->ExceptionAddress, (PTSTR) faultModule,
            sizeof(faultModule), section, offset)) {
        section = 0;
        offset = 0;
    }
    _snprintf_s(errAddr, MAX_ERR_INFO -1, _T("  %08X %02X:%08X (%s)"), (intptr_t)exceptionInfo->ExceptionRecord->ExceptionAddress,
            section, offset, faultModule);
    _snprintf_s(errCode, MAX_ERR_INFO -1, _T("Exception code: %08X "), exceptionInfo->ExceptionRecord->ExceptionCode);

    ofs << "Exception: " << std::endl;
    ofs << "Application  :" << TAG_NAME << "(pid = " << GetCurrentProcessId() << ")" << std::endl;
    ofs << "Time         :" << systemTime.wYear << "-" << systemTime.wMonth << "-" << systemTime.wDay << " "
            << systemTime.wHour << ":" << systemTime.wMinute << ":" << systemTime.wSecond << std::endl;

    ofs << "Crash address:" << errAddr << std::endl;
    ofs << "Crash reason :" << GetExceptionTypeInfo(exceptionInfo) << "(" << errCode << ")" << std::endl;
    return;
}


void WriteDumpLogInfo(EXCEPTION_POINTERS *exceptionInfo) {
    if (nullptr == exceptionInfo) {
        return;
    }
    std::ofstream ofs;
    std::string logFileName = CreateLogFileName();
    ofs.open(logFileName.c_str());
    WriteExceptionInfo(exceptionInfo, ofs);
    WriteStackInfo(exceptionInfo->ContextRecord, ofs);
    ofs.close();

}

LONG WINAPI MSPUnhandledExceptionFilter(PEXCEPTION_POINTERS pExceptionPointers) {
    if (nullptr == pExceptionPointers) {
        TerminateProcess(GetCurrentProcess(), 0);
        return EXCEPTION_EXECUTE_HANDLER;
    }

    // The dump writer itself must never take the process down, otherwise the
    // original failure cannot be analysed afterwards.
    __try {
        WriteMiniDump(pExceptionPointers);
        WriteDumpLogInfo(pExceptionPointers);
    } __except (EXCEPTION_EXECUTE_HANDLER) {
    }

    // Do not call exit() here: it runs the static/global destructors while the
    // process state is already corrupted, which caused a second crash inside
    // ~PushflowRenderPlayer when the crash handler was triggered (V1104.01 analysis).
    TerminateProcess(GetCurrentProcess(), pExceptionPointers->ExceptionRecord->ExceptionCode);
    return EXCEPTION_EXECUTE_HANDLER;
}

LONG WINAPI MSPCatchDllFilter(PEXCEPTION_POINTERS pExceptionPointers) {
    WriteMiniDump(pExceptionPointers);
    WriteDumpLogInfo(pExceptionPointers);
    return EXCEPTION_EXECUTE_HANDLER ;
}

void InitCrashDumper(const std::string &tag) {

    if (!tag.empty()) {
        TAG_NAME = const_cast<char *>(tag.c_str());
    }

    _snprintf_s(dumpLogPath, sizeof(dumpLogPath) - 1, LOG_PATH.c_str(), TAG_NAME);
    _snprintf_s(dumpFilePath, sizeof(dumpFilePath) - 1, DUMP_PATH.c_str(), TAG_NAME);

    fs::path dumpSavePath(dumpFilePath);
    if (!fs::is_directory(dumpSavePath)) {
        fs::create_directories(dumpSavePath);
    }

    fs::path logSavePath(dumpLogPath);
    if (!fs::is_directory(logSavePath)) {
        fs::create_directories(logSavePath);
    }


    SetUnhandledExceptionFilter(MSPUnhandledExceptionFilter);
}








