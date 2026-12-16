// kmc_client.h — KMC 操作处理器
//
// 【设计说明】
//   KMC 命令通过 description == "kmc_command" 路由到 KmcClient，
//   不修改 MspSrvMediaHandler[] 命令表，实现关注点分离。
//   g_kmcMutex 互斥锁定义在 kmc_client.cpp 中（文件级静态变量）。
//
#ifndef ESDK_MSP_KMC_CLIENT_H
#define ESDK_MSP_KMC_CLIENT_H

#include "json.h"
#include <string>

// ============================================================================
// KMC 命令号定义
// ----------------------------------------------------------------------------
// 【重要】KMC 与媒体通道命令共用 MspServiceFlag=0x0001（高16位），但媒体命令
// 枚举（MEDIA_CMD_*/DEVICE_CMD_*）已占用低16位 0x0000~0x001D（见 msp_service_media.h）。
// 原 KMC 定义 0x10001~0x1000B 与媒体命令低位重叠，导致 JS 侧 _mediaSdkRspFuncs
// 以 rsp(=cmd) 为 key 时回调互相覆盖（E2EE 通话的 KMC 响应与媒体通道响应错配）。
// 现统一将 KMC 命令号迁移至低16位 0x0080 起的专用区间（0x10080~0x1008A），
// 彻底避开媒体命令表，且所有 KMC 命令号在 JS 响应路由中保持唯一。
// ============================================================================
#define KMC_CMD_BASE 0x10000  // 高16位 = MspServiceFlag(0x0001)，与媒体服务同通道（按 description="kmc_command" 路由）
#define KMC_CMD_INIT 0x10080
#define KMC_CMD_FINALIZE 0x10081
#define KMC_CMD_START_DOWNLOAD 0x10082
#define KMC_CMD_STOP_DOWNLOAD 0x10083
#define KMC_CMD_CREATE_SESSION 0x10084
#define KMC_CMD_RELEASE_SESSION 0x10085
#define KMC_CMD_GET_MIKEY 0x10086
#define KMC_CMD_ENCRYPT_RTP 0x10087   // 预留（由媒体通道层直接调用 C++ API）
#define KMC_CMD_DECRYPT_SRTP 0x10088  // 预留（同上）
#define KMC_CMD_CERT_REFRESH 0x10089
#define KMC_CMD_SET_GMK 0x1008A

class KmcClient {
public:
    KmcClient();
    ~KmcClient();

    // KMC 命令分发入口
    bool ProcessKmcMsg(Json::Value &root, Json::Value &jsonRsp);

private:
    // KMC 操作处理函数（返回值 int: 0=成功, 非零=失败）
    int OnKmcInit(Json::Value &param, Json::Value &rsp);
    int OnKmcFinalize(Json::Value &param, Json::Value &rsp);
    int OnKmcStartDownload(Json::Value &param, Json::Value &rsp);
    int OnKmcStopDownload(Json::Value &param, Json::Value &rsp);
    int OnKmcCreateSession(Json::Value &param, Json::Value &rsp);
    int OnKmcReleaseSession(Json::Value &param, Json::Value &rsp);
    int OnKmcGetMikey(Json::Value &param, Json::Value &rsp);
    int OnKmcCertRefresh(Json::Value &param, Json::Value &rsp);
    int OnKmcSetGmk(Json::Value &param, Json::Value &rsp);

    // IPv4 地址校验
    static bool IsValidIPv4(const std::string &ip);
    // 主机校验（IPv4 或域名，放宽支持域名）
    static bool IsValidHost(const std::string &host);

    // KMS 连接参数缓存（kmsIP/kmsPort 由 JSSDK encryptServer 解析后传入，kmsUri 使用 kmsIP 填充）
    std::string m_kmcKmsUri;
    std::string m_kmcKmsIP;
    int m_kmcKmsPort;

    // 下载密钥材料参数缓存（提升为成员以延长生命周期）：StartDownloadKeyMaterial 的参数为
    // 非 const 引用且会启动 detached 后台周期线程；若传局部变量，函数返回后局部被销毁，
    // 后台线程若仍持有其引用/指针将访问悬空内存导致 msp_s 崩溃。成员生命周期与实例一致可避免。
    std::string m_kmcDlKmsUri;
    std::string m_kmcDlUserUri;
    std::string m_kmcDlToken;
    std::string m_kmcDlPassword;
    std::string m_kmcDlClientID;
    std::string m_kmcDlDeviceID;
    std::string m_kmcDlKmsIP;
    std::string m_kmcDlKmsPort;
};

#endif  // ESDK_MSP_KMC_CLIENT_H
