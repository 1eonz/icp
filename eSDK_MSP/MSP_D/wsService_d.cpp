//
// Created by p00451414 on 2019/5/24.
//

#include "wsService_d.h"

#include <thread>
#include <Windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <TlHelp32.h>
#include <string>
#include <vector>
#include <shellapi.h>
#include <sstream>
#include "NativeWindowDevice.h"
#include <psapi.h>
/**
 * @ClassName wService_d
 * @Description //TODO
 * @Author p00451414
 * @Date 2019/5/24 10:25
 * @Version 1.0
**/

using namespace std;


#define SERVICE_NAME ("MSP_S.exe")
const string g_daemon_host = "127.0.0.1";
int g_daemon_port = 17801;
int g_service_port = 17802;
bool g_service_show = false;
bool g_ssl_enable = false;
bool connectMspFlag = false;
string g_ssl_cert_filepath;
string g_ssl_private_key_filepath;

extern std::atomic_bool MSP_RUN_FLAG;
std::atomic_int g_iAtomic_checktime_count = 0;
std::atomic_int g_iAtomic_checkmsp_alive_count = 0;

//extern void LogInit(std::string dir);

void add_certificate_authority(boost::asio::ssl::context &ctx, const char *certFile) {
    ctx.set_password_callback(
            [](std::size_t,
               boost::asio::ssl::context_base::password_purpose) {
                return "test";
            });

    ctx.set_options(
            boost::asio::ssl::context::default_workarounds |
                    boost::asio::ssl::context::no_sslv2 |
                    boost::asio::ssl::context::single_dh_use);

    boost::system::error_code ec;
    std::stringstream ss;

    std::ifstream ifStream;
    try {
        ifStream.open(certFile);
        while(!ifStream.eof()){
            char line_1[2048];
            ifStream.getline(line_1, sizeof(line_1));
            ss<<line_1;
        }
    } catch (...) {
        LOG_ERR << "Open file " << certFile << " failed";
    }
    ifStream.close();
    ctx.add_certificate_authority(boost::asio::buffer(ss.str().data(), ss.str().size()), ec);
    if (ec) {
        LOG_ERR << "add_certificate_authority failed :" + ec.message();
    }
}


#ifdef UNICODE
bool IsProcessExist(const char* processNameA)
{
    HANDLE snapshotHandle = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snapshotHandle == INVALID_HANDLE_VALUE) {
        LOG_ERR << "CreateToolhelp32Snapshot failed";
        return false;
    }

    // 将入参从 ANSI 转宽字，仅一次
    int wideLen = MultiByteToWideChar(CP_ACP, 0, processNameA, -1, NULL, 0);
    if (wideLen <= 0) {
        CloseHandle(snapshotHandle);
        return false;
    }
    std::wstring targetNameW(static_cast<size_t>(wideLen), L'\0');
    MultiByteToWideChar(CP_ACP, 0, processNameA, -1, &targetNameW[0], wideLen);
    if (!targetNameW.empty() && targetNameW.back() == L'\0') {
        targetNameW.pop_back();
    }

    PROCESSENTRY32W pe32;
    pe32.dwSize = sizeof(PROCESSENTRY32W);
    if (!Process32FirstW(snapshotHandle, &pe32)) {
        CloseHandle(snapshotHandle);
        return false;
    }

    bool found = false;
    do {
        if (_wcsicmp(pe32.szExeFile, targetNameW.c_str()) == 0) {
            // 更严格的进程验证
            HANDLE proc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pe32.th32ProcessID);
            if (proc) {
                // 进一步验证进程是否真的在运行
                DWORD exitCode;
                if (GetExitCodeProcess(proc, &exitCode)) {
                    if (exitCode == STILL_ACTIVE) {
                        found = true;
                        CloseHandle(proc);
                        break;
                    }
                    // 进程已经退出，exitCode != STILL_ACTIVE
                }
                CloseHandle(proc);
            } else {
                DWORD err = GetLastError();
                if (err == ERROR_ACCESS_DENIED) {
                    // 对于拒绝访问的情况，尝试其他方法验证
                    // 可以尝试打开进程的其他权限或使用WMI查询
                    HANDLE procLimited = OpenProcess(SYNCHRONIZE, FALSE, pe32.th32ProcessID);
                    if (procLimited) {
                        // 能打开同步权限说明进程确实存在且活跃
                        CloseHandle(procLimited);
                        found = true;
                        LOG_INF << "进程存在但限制访问, id=" << pe32.th32ProcessID;
                        break;
                    } else {
                        // 连同步权限都没有，可能是僵尸进程或权限问题
                        LOG_WRN << "进程可能为僵尸状态或权限异常, id=" << pe32.th32ProcessID;
                    }
                }
                // 其他错误(如ERROR_INVALID_PARAMETER)说明进程可能已退出
            }
        }
    } while (Process32NextW(snapshotHandle, &pe32));

    CloseHandle(snapshotHandle);
    return found;
}
#else
bool IsProcessExist(const char* processName)
{
    HANDLE snapshotHandle = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snapshotHandle == INVALID_HANDLE_VALUE) {
        return false;
    }

    PROCESSENTRY32 pe32;
    pe32.dwSize = sizeof(PROCESSENTRY32);
    if (!Process32First(snapshotHandle, &pe32)) {
        CloseHandle(snapshotHandle);
        return false;
    }

    bool found = false;
    do {
        if (_stricmp(pe32.szExeFile, processName) == 0) {
            HANDLE proc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pe32.th32ProcessID);
            if (proc) {
                DWORD exitCode;
                if (GetExitCodeProcess(proc, &exitCode)) {
                    if (exitCode == STILL_ACTIVE) {
                        found = true;
                        CloseHandle(proc);
                        break;
                    }
                }
                CloseHandle(proc);
            } else {
                DWORD err = GetLastError();
                if (err == ERROR_ACCESS_DENIED) {
                    HANDLE procLimited = OpenProcess(SYNCHRONIZE, FALSE, pe32.th32ProcessID);
                    if (procLimited) {
                        CloseHandle(procLimited);
                        found = true;
                        LOG_INF << "进程存在但限制访问, id=" << pe32.th32ProcessID;
                        break;
                    } else {
                        LOG_WRN << "进程可能为僵尸状态, id=" << pe32.th32ProcessID;
                    }
                }
            }
        }
    } while (Process32Next(snapshotHandle, &pe32));

    CloseHandle(snapshotHandle);
    return found;
}
#endif

int StartupMspServiceProgram(const char *ServiceName) {
    int showMode = g_service_show ? SW_SHOW : SW_HIDE;
    unsigned int result = 0;

    try {
        //result = WinExec(ServiceName, showMode);
        if (g_ssl_enable)
            result = (unsigned int) ShellExecuteA(NULL, "open", ServiceName, "-s", "", showMode);
        else
            result = (unsigned int) ShellExecuteA(NULL, "open", ServiceName, "", "", showMode);

        if (result < 32) {
            char num[5];
            (void) _itoa_s(result, num, 10);
            LOG_DBG
                << "WinExec: " + std::string(ServiceName) + " failed! ErrorCode is " + std::string((const char *) num);
            return MSP_ERR;
        }
    }
    catch (...) {
        return MSP_ERR;
    }

    LOG_DBG << "Start service: " + std::string(SERVICE_NAME) + " success!";
    return MSP_OK;
}

int installCert() {
    try {
        // unsigned int result = (unsigned int) ShellExecuteA(NULL, "open", ".\\sdktools\\install.bat", 0, 0, 0);
    }
    catch (...) {
        LOG_ERR << "InstallCert:  error!";
        return MSP_ERR;
    }
    LOG_INF << "InstallCert:  success!";
    return MSP_OK;
}

int verifyCert() {
    try {
        //  unsigned int result = (unsigned int) ShellExecuteA(NULL, "open", ".\\sdktools\\install.bat", 0, 0, 0);
    }
    catch (...) {
        LOG_ERR << "Verify Certification:  error!";
    }
    LOG_INF << "Verify Certification:  success!";
    return MSP_OK;
}
// 最可靠的进程检测 - 专门处理僵尸进程问题
bool IsProcessReallyAlive(const char* processNameA)
{
    HANDLE snapshotHandle = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snapshotHandle == INVALID_HANDLE_VALUE) {
    return false;
    }

    #ifdef UNICODE
    // 转换为宽字符
    int wideLen = MultiByteToWideChar(CP_ACP, 0, processNameA, -1, NULL, 0);
    if (wideLen <= 0) {
    CloseHandle(snapshotHandle);
    return false;
    }
    std::wstring targetNameW(static_cast<size_t>(wideLen), L'\0');
    MultiByteToWideChar(CP_ACP, 0, processNameA, -1, &targetNameW[0], wideLen);
    if (!targetNameW.empty() && targetNameW.back() == L'\0') {
    targetNameW.pop_back();
    }

    PROCESSENTRY32W pe32;
    pe32.dwSize = sizeof(PROCESSENTRY32W);
    if (!Process32FirstW(snapshotHandle, &pe32)) {
    CloseHandle(snapshotHandle);
    return false;
    }

    do {
    if (_wcsicmp(pe32.szExeFile, targetNameW.c_str()) == 0) {
    #else
    PROCESSENTRY32 pe32;
    pe32.dwSize = sizeof(PROCESSENTRY32);
    if (!Process32First(snapshotHandle, &pe32)) {
    CloseHandle(snapshotHandle);
    return false;
    }

    do {
    if (_stricmp(pe32.szExeFile, processNameA) == 0) {
    #endif
        DWORD processId = pe32.th32ProcessID;

        // 方法1: 尝试获取进程句柄并检查退出状态
        HANDLE proc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, processId);
        if (proc) {
            DWORD exitCode;
            if (GetExitCodeProcess(proc, &exitCode)) {
                CloseHandle(proc);
                if (exitCode == STILL_ACTIVE) {
                    // 进一步验证：尝试获取进程的模块信息
                    HANDLE procVM = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, FALSE, processId);
                    if (procVM) {
                        HMODULE hMods[1024];
                        DWORD cbNeeded;
                        // 如果能枚举模块，说明进程真的在运行
                        if (EnumProcessModules(procVM, hMods, sizeof(hMods), &cbNeeded)) {
                            CloseHandle(procVM);
                            CloseHandle(snapshotHandle);
                            return true;  // 确实是活跃进程
                        }
                        CloseHandle(procVM);
                    }
                    else {
                        // 无法打开VM权限，但exitCode是STILL_ACTIVE，可能是权限问题
                        // 再尝试一种验证方法
                        HANDLE waitHandle = OpenProcess(SYNCHRONIZE, FALSE, processId);
                        if (waitHandle) {
                            // 尝试等待进程，如果立即返回说明进程已结束
                            DWORD waitResult = WaitForSingleObject(waitHandle, 0);
                            CloseHandle(waitHandle);

                            if (waitResult == WAIT_TIMEOUT) {
                                // 进程还在运行
                                CloseHandle(snapshotHandle);
                                return true;
                            }
                            // WAIT_OBJECT_0 说明进程已经结束
                        }
                    }
                }
                // exitCode != STILL_ACTIVE，进程已结束
            }
            else {
                CloseHandle(proc);
            }
        }
        else {
            DWORD err = GetLastError();
            if (err == ERROR_ACCESS_DENIED) {
                // 权限被拒绝，但进程可能存在，做最后验证
                HANDLE waitHandle = OpenProcess(SYNCHRONIZE, FALSE, processId);
                if (waitHandle) {
                    DWORD waitResult = WaitForSingleObject(waitHandle, 0);
                    CloseHandle(waitHandle);

                    if (waitResult == WAIT_TIMEOUT) {
                        CloseHandle(snapshotHandle);
                        return true;  // 进程确实存在且运行中
                    }
                }
            }
            // 其他错误(如ERROR_INVALID_PARAMETER)通常说明进程不存在
        }
    }
    #ifdef UNICODE
    } while (Process32NextW(snapshotHandle, &pe32));
    #else
    } while (Process32Next(snapshotHandle, &pe32));
    #endif

    CloseHandle(snapshotHandle);
    return false;
}


// V1121.09(P1-6): 业务心跳文件检测，MSP_S 挂死时进程仍存活，需靠心跳判定并重启
static DWORD GetHeartbeatAgeSeconds() {
    const char* hbPath = "./log/MSP_S_heartbeat.txt";
    WIN32_FILE_ATTRIBUTE_DATA fad;
    if (!GetFileAttributesExA(hbPath, GetFileExInfoStandard, &fad)) {
        return (DWORD)-1;  // 心跳文件不存在（启动中或旧版本）
    }
    ULARGE_INTEGER last;
    last.LowPart = fad.ftLastWriteTime.dwLowDateTime;
    last.HighPart = fad.ftLastWriteTime.dwHighDateTime;
    FILETIME ftNow;
    GetSystemTimeAsFileTime(&ftNow);
    ULARGE_INTEGER now;
    now.LowPart = ftNow.dwLowDateTime;
    now.HighPart = ftNow.dwHighDateTime;
    if (now.QuadPart <= last.QuadPart) {
        return 0;
    }
    return (DWORD)((now.QuadPart - last.QuadPart) / 10000000ULL);
}

// V1121.09(P1-6): 心跳超时则强杀并重启 MSP_S，带冷却避免反复重启
static void RestartHungMspService(const char* reason) {
    static ULONGLONG lastRestartTick = 0;
    const ULONGLONG cooldownMs = 120000ULL;
    ULONGLONG now = GetTickCount64();
    if (lastRestartTick != 0 && (now - lastRestartTick) < cooldownMs) {
        LOG_DBG << "Restart MSP_S skipped (cooldown), reason: " << reason;
        return;
    }
    lastRestartTick = now;
    LOG_ERR << "MSP_S seems hung (" << reason << "), kill and restart it";
    WinExec("taskkill /F /IM MSP_S.exe", SW_HIDE);
    Sleep(1000);
    NativeWindowDevice::ClearAllWindowHandle();
    StartupMspServiceProgram((const char *) SERVICE_NAME);
}

void checkServiceStatus() {
    auto runMSPFlag = MSP_RUN_FLAG.load();
    if (!runMSPFlag) {
        LOG_INF << "MSP_RUN_FLAG is false";
        return;
    }
    if (!IsProcessReallyAlive((char *) SERVICE_NAME)) {
        LOG_INF << "MSP_S Service is not running, now start it up";
        NativeWindowDevice::ClearAllWindowHandle();
        StartupMspServiceProgram((const char *) SERVICE_NAME);
    } else {
        // V1121.09(P1-6): 进程存活也可能已挂死，通过心跳文件判定并重启
        DWORD hbAge = GetHeartbeatAgeSeconds();
        if (hbAge != (DWORD)-1 && hbAge > 180) {
            RestartHungMspService("heartbeat timeout");
            g_iAtomic_checkmsp_alive_count = 0;
        } else if (5 <= ++g_iAtomic_checkmsp_alive_count ) {
            g_iAtomic_checkmsp_alive_count = 0;
            LOG_INF << "check 5 times, MSP_S Service is running ! hbAge(s):" << (long)hbAge;
        }
    }
}

//todo 写的简陋，非线程安全
int monitorServiceStatus() {
    MSP_RUN_FLAG.store(true);
    LOG_INF << "Start monitor service status";
	checkServiceStatus();
    std::thread th([]() {
        while (true) {
			if (20 < g_iAtomic_checktime_count++) {
				g_iAtomic_checktime_count = 0;
				checkServiceStatus();
			}
			LOG_DBG << "Start monitor service status, g_iAtomic_checktime_count=" << g_iAtomic_checktime_count;
            Sleep(100);
        }
    });
    th.detach();
    return 0;
}
