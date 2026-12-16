// kmc_client.cpp — KMC 操作处理器实现
//
// 【设计说明】
//   - g_kmcMutex 为文件级静态变量，保护 KMC 初始化/去初始化等全局操作
//   - ProcessKmcMsg 本身不加锁，各处理函数根据需要自行加锁
//   - 异常通过 try-catch 兜底，返回 success=false + errorMessage
//   - KMS 连接参数（kmsIP/kmsPort）由 JSSDK encryptServer 解析后传入
//   - online_mode 和 cipher_type 从 MSP_Config.ini [KMC] 段读取
//
#include "kmc_client.h"
#include "media_util.h"
#include "mediasdk/include/lpconfig.h"
#include "media_log.h"
#include "common/log/logsrv.h"  // MSP_LOG_INFO / MSP_LOG_ERROR
#include <shlobj.h>
#include <map>
#include <regex>
#include <boost/thread/mutex.hpp>
// KMC SDK 头 IKmcService.h 内部将 unique_ptr/mutex 作为导出类的静态成员，
// 触发 C4251（dll 接口警告）。该问题属于 SDK 头自身，第三方不可改，
// 在此仅对 include 作用域抑制，避免污染其余编译单元。
#pragma warning(push)
#pragma warning(disable : 4251)
#include "IKmcService.h"  // 自动引入 Commstruct.h
#pragma warning(pop)

// ============================================================================
// KMC SDK 全局静态变量（文件级）
// ============================================================================
static KMC::IKmcService *g_kmcService = nullptr;
static bool g_kmcInited = false;
static bool g_kmcDownloadStarted = false;  // 下载活动是否已启动（防止二次启动后台 detached 线程导致崩溃）
static boost::mutex g_kmcMutex;            // 文件级互斥锁，保护 Init/Finalize/StartDownload/StopDownload

// 透传模式总开关（验证业务接口用），是否启用由 MSP 配置文件控制
// 配置项：MSP_Config.ini -> [KMC] kmc_passthrough
// 取值：true/1 启用打桩（跳过真实 KMC SDK / RTP 加解密，直接返回占位成功或原样透传）；
//       false/0 走真实 KMC 流程。默认 true（与历史常开行为一致），
//       生产环境请置为 false。
// 读取一次后缓存，运行时修改需重启进程生效。
static bool KmcPassthroughEnabled()
{
    static bool s_inited = false;
    static bool s_enabled = true;  // 默认与历史行为一致：打桩开启
    if (!s_inited) {
        const char *v = lp_config_get_string(get_cfg(), "KMC", "kmc_passthrough", "true");
        s_enabled = (v != NULL && (strcmp(v, "true") == 0 || strcmp(v, "1") == 0));
        s_inited = true;
    }
    return s_enabled;
}

// 透传模式下的会话号自增计数，以及 会话Id → mikey 的映射
// （替代真实 KMC SDK 的会话状态，getMikey/releaseSession 据此回传/清理）
static uint64_t s_passthroughSessionId = 0x1000;
static std::map<uint64_t, std::string> s_passthroughMikeyStore;

// ============================================================================
// 构造 / 析构
// ============================================================================
KmcClient::KmcClient() : m_kmcKmsUri(""), m_kmcKmsIP(""), m_kmcKmsPort(8026)
{}

KmcClient::~KmcClient()
{}

// ============================================================================
// KMC 命令分发入口
// ============================================================================
bool KmcClient::ProcessKmcMsg(Json::Value &root, Json::Value &jsonRsp)
{
    MSP_LOG_INFO << "KmcClient msg: " << root.toStyledString();
    unsigned int kmcCmd = root["cmd"].asUInt();
    int ret = 0;

    try {
        switch (kmcCmd) {
            case KMC_CMD_INIT:
                ret = OnKmcInit(root["param"], jsonRsp);
                break;
            case KMC_CMD_FINALIZE:
                ret = OnKmcFinalize(root["param"], jsonRsp);
                break;
            case KMC_CMD_START_DOWNLOAD:
                ret = OnKmcStartDownload(root["param"], jsonRsp);
                break;
            case KMC_CMD_STOP_DOWNLOAD:
                ret = OnKmcStopDownload(root["param"], jsonRsp);
                break;
            case KMC_CMD_CREATE_SESSION:
                ret = OnKmcCreateSession(root["param"], jsonRsp);
                break;
            case KMC_CMD_RELEASE_SESSION:
                ret = OnKmcReleaseSession(root["param"], jsonRsp);
                break;
            case KMC_CMD_GET_MIKEY:
                ret = OnKmcGetMikey(root["param"], jsonRsp);
                break;
            case KMC_CMD_CERT_REFRESH:
                ret = OnKmcCertRefresh(root["param"], jsonRsp);
                break;
            case KMC_CMD_SET_GMK:
                ret = OnKmcSetGmk(root["param"], jsonRsp);
                break;
            default: {
                MSP_LOG_ERROR << "Unknown KMC command: 0x" << std::hex << kmcCmd;
                jsonRsp["description"] = root["description"];
                jsonRsp["rsp"] = root["cmd"].asUInt();
                jsonRsp["result"] = 0;
                jsonRsp["success"] = false;
                jsonRsp["errorMessage"] = "Unknown KMC command";
                return true;
            }
        }
    } catch (std::exception &e) {
        MSP_LOG_ERROR << "Process KMC msg exception: " << e.what();
        jsonRsp["description"] = root["description"];
        jsonRsp["rsp"] = root["cmd"].asUInt();
        jsonRsp["result"] = 0;
        jsonRsp["success"] = false;
        jsonRsp["errorMessage"] = std::string("KMC internal error: ") + e.what();
        return true;
    } catch (...) {
        MSP_LOG_ERROR << "Process KMC msg unknown exception!";
        jsonRsp["description"] = root["description"];
        jsonRsp["rsp"] = root["cmd"].asUInt();
        jsonRsp["result"] = 0;
        jsonRsp["success"] = false;
        jsonRsp["errorMessage"] = "KMC internal error";
        return true;
    }

    jsonRsp["description"] = root["description"];
    jsonRsp["rsp"] = root["cmd"].asUInt();
    jsonRsp["result"] = 0;
    return true;
}

// ============================================================================
// OnKmcInit — KMC SDK 初始化
// ============================================================================
int KmcClient::OnKmcInit(Json::Value &param, Json::Value &rsp)
{
    boost::mutex::scoped_lock guard(g_kmcMutex);

    // === 桩/透传模式（打桩测试）：跳过真实 KMC SDK 调用，直接返回桩成功 ===
    if (KmcPassthroughEnabled()) {
        std::string kmsIP = param.get("kmsIP", "").asString();
        int kmsPort = param.get("kmsPort", 8026).asInt();
        MSP_LOG_INFO << "[KMC-STUB] OnKmcInit: return stubbed success"
                        " (skip real KMC SDK), kmsIP="
                     << kmsIP << ", kmsPort=" << kmsPort;
        // 仍缓存 KMS 连接参数，便于后续桩函数/业务链路保持一致
        // kmsUri 固定为 KMS 域名（与真实分支一致），kmsIP 保留 encryptServer 解析值用于连接
        m_kmcKmsIP = kmsIP;
        m_kmcKmsUri = "kms.tdtech.com";
        m_kmcKmsPort = kmsPort;
        g_kmcInited = true;
        rsp["success"] = true;
        rsp["data"] = true;
        return 0;
    }

    if (g_kmcInited) {
        rsp["success"] = true;
        rsp["data"] = true;
        return 0;
    }

    // === 从 JSSDK param 获取 KMS 连接参数（由 encryptServer="https://ip:port" 解析而来）===
    std::string kmsIP = param.get("kmsIP", "").asString();
    int kmsPort = param.get("kmsPort", 8026).asInt();

    // === 从 MSP_Config.ini [KMC] 段读取非连接类配置 ===
    std::string onlineModeStr = lp_config_get_string(get_cfg(), "KMC", "online_mode", "true");
    bool onlineMode = (onlineModeStr == "true" || onlineModeStr == "1");
    int cipherType = lp_config_get_int(get_cfg(), "KMC", "cipher_type", 2);

    // === 默认值填充与校验 ===
    if (kmsPort <= 0 || kmsPort > 65535) {
        kmsPort = 8026;
        MSP_LOG_WARNING << "Invalid KMC kmsPort from encryptServer, using default 8026";
    }
    if (cipherType != 2) {
        cipherType = 2;
        MSP_LOG_WARNING << "Unsupported KMC cipher_type in MSP_Config.ini, using default 2 (AEAD_AES_256_GCM)";
    }
    if (!kmsIP.empty() && !IsValidHost(kmsIP)) {
        MSP_LOG_ERROR << "Invalid KMC kmsIP from encryptServer: " << kmsIP << ", KMC init aborted";
        rsp["success"] = false;
        rsp["errorMessage"] = "KMC config invalid: kms_ip format error";
        return 0;
    }
    if (kmsIP.empty()) {
        MSP_LOG_ERROR << "KMC config incomplete: encryptServer kmsIP is empty, KMC init aborted";
        rsp["success"] = false;
        rsp["errorMessage"] = "KMC config incomplete: encryptServer kmsIP required";
        return 0;
    }

    // === 缓存 KMS 连接参数到成员变量 ===
    // kmsUri 固定为 KMS 域名 kms.tdtech.com（KMC SDK 以此为密钥材料归属标识，
    // 实际网络连接仍使用 encryptServer 解析出的 kmsIP）
    m_kmcKmsUri = "kms.tdtech.com";
    m_kmcKmsIP = kmsIP;
    m_kmcKmsPort = kmsPort;

    MSP_LOG_INFO << "KMC config: kms_uri=" << m_kmcKmsUri << "(fixed)"
                 << ", kms_ip=" << kmsIP << "(from encryptServer)"
                 << ", kms_port=" << kmsPort << "(from encryptServer)"
                 << ", online_mode=" << (onlineMode ? "true" : "false") << "(from ini)"
                 << ", cipher_type=" << cipherType << "(from ini)";

    // === 初始化 KMC SDK ===
    // 日志/存储目录与 MediaSDK 保持一致，使用相对工作目录的 ./log（与 AddLogModule("mediaSDK", "./log") 同目录）
    std::string appDir = ".\\log";
    std::string kmcLogPath = appDir + "\\kmc.log";
    std::string kmcStoragePath = ".\\kmc_storage";
    char curDir[MAX_PATH] = {0};
    if (GetCurrentDirectoryA(MAX_PATH, curDir) > 0) {
        kmcStoragePath = std::string(curDir) + "\\kmc_storage";
    }

    // 显式创建 ./log 目录，确保 KMC 日志可写（不依赖部署环境预置）
    DWORD retLog = SHCreateDirectoryExA(NULL, appDir.c_str(), NULL);
    if (retLog != ERROR_SUCCESS && retLog != ERROR_ALREADY_EXISTS) {
        MSP_LOG_WARNING << "KMC: failed to create " << appDir << ", err=" << retLog;
    }

    DWORD retStorage = SHCreateDirectoryExA(NULL, kmcStoragePath.c_str(), NULL);
    if (retStorage != ERROR_SUCCESS && retStorage != ERROR_ALREADY_EXISTS) {
        MSP_LOG_WARNING << "KMC: failed to create " << kmcStoragePath << ", err=" << retStorage;
    }

    uint8_t teeType = static_cast<uint8_t>(param.get("teeType", 0).asInt());
    bool teeSwitch = param.get("teeSwitch", false).asBool();

    try {
        g_kmcService = &KMC::IKmcService::GetInstance();
        auto result = g_kmcService->InitKmc(onlineMode,
                                            teeType,
                                            teeSwitch,
                                            std::vector<uint8_t>(),
                                            0,
                                            "",
                                            false,
                                            kmcLogPath,
                                            kmcStoragePath,
                                            cipherType);
        g_kmcInited = result.success;
        rsp["success"] = result.success;
        rsp["data"] = result.data;
        if (!result.success) {
            MSP_LOG_ERROR << "KMC InitKmc failed: " << result.errorMessage;
            rsp["errorMessage"] = result.errorMessage;
            g_kmcService = nullptr;
            KMC::IKmcService::DestroyInstance();
        } else {
            MSP_LOG_INFO << "KMC SDK initialized successfully";
        }
    } catch (std::exception &e) {
        MSP_LOG_ERROR << "KMC InitKmc exception: " << e.what();
        g_kmcInited = false;
        rsp["success"] = false;
        rsp["errorMessage"] = std::string("KMC InitKmc exception: ") + e.what();
    } catch (...) {
        MSP_LOG_ERROR << "KMC InitKmc unknown exception";
        g_kmcInited = false;
        rsp["success"] = false;
        rsp["errorMessage"] = "KMC InitKmc unknown exception";
    }
    return 0;
}

// ============================================================================
// OnKmcFinalize — KMC SDK 去初始化
// ============================================================================
int KmcClient::OnKmcFinalize(Json::Value &param, Json::Value &rsp)
{
    boost::mutex::scoped_lock guard(g_kmcMutex);

    // === 桩/透传模式（打桩测试）：跳过真实 KMC SDK 调用，直接返回桩成功 ===
    if (KmcPassthroughEnabled()) {
        MSP_LOG_INFO << "[KMC-STUB] OnKmcFinalize: return stubbed success"
                        " (skip real KMC SDK)";
        g_kmcInited = false;
        g_kmcDownloadStarted = false;  // 重置下载状态
        rsp["success"] = true;
        rsp["data"] = true;
        return 0;
    }

    if (!g_kmcInited) {
        rsp["success"] = true;
        rsp["data"] = true;
        return 0;
    }

    try {
        if (g_kmcService) {
            g_kmcService->FinalizeKmc(true);
        }
        KMC::IKmcService::DestroyInstance();
        g_kmcService = nullptr;
        g_kmcInited = false;
        g_kmcDownloadStarted = false;  // 重置下载状态
        rsp["success"] = true;
        rsp["data"] = true;
        MSP_LOG_INFO << "KMC SDK finalized successfully";
    } catch (std::exception &e) {
        MSP_LOG_ERROR << "KMC FinalizeKmc exception: " << e.what();
        rsp["success"] = false;
        rsp["errorMessage"] = std::string("KMC FinalizeKmc exception: ") + e.what();
    } catch (...) {
        MSP_LOG_ERROR << "KMC FinalizeKmc unknown exception";
        rsp["success"] = false;
        rsp["errorMessage"] = "KMC FinalizeKmc unknown exception";
    }
    return 0;
}

// ============================================================================
// OnKmcStartDownload — 启动密钥材料下载
// ============================================================================
int KmcClient::OnKmcStartDownload(Json::Value &param, Json::Value &rsp)
{
    // g_kmcMutex 保护 Init/Finalize/StartDownload/StopDownload 对 SDK 单例的并发访问
    boost::mutex::scoped_lock guard(g_kmcMutex);

    // === 桩/透传模式（打桩测试）：跳过真实 KMC SDK 调用，直接返回桩成功 ===
    if (KmcPassthroughEnabled()) {
        std::string userUri = param.get("userUri", "").asString();
        MSP_LOG_INFO << "[KMC-STUB] OnKmcStartDownload: return stubbed success"
                        " (skip real KMC SDK), userUri="
                     << userUri;
        // 与 OnKmcInit 桩分支对称：标记下载已启动，避免后续重复触发
        g_kmcDownloadStarted = true;
        rsp["success"] = true;
        rsp["data"] = true;
        return 0;
    }

    if (!g_kmcService || !g_kmcInited) {
        rsp["success"] = false;
        rsp["errorMessage"] = "KMC not initialized";
        return 0;
    }

    // 去重：StartDownloadKeyMaterial 会启动后台 detached 周期线程持续刷新密钥材料；
    // 二次启动会与已有线程并发使用 SDK 单例的 libcurl handle（违反线程安全），导致原生层
    // 崩溃并拖垮 msp_s。若下载活动已在进行，直接返回成功，不重复调用。
    if (g_kmcDownloadStarted) {
        MSP_LOG_INFO << "KMC StartDownload ignored: download already started (avoid re-entrant crash)";
        rsp["success"] = true;
        rsp["data"] = true;
        return 0;
    }

    // 填充下载参数到成员变量（延长生命周期）：StartDownloadKeyMaterial 参数为非 const 引用
    // 且会启动 detached 后台周期线程；若传局部变量，函数返回后局部销毁，后台线程若持有
    // 其引用/指针将访问悬空内存导致 msp_s 崩溃。成员生命周期与 KmcClient 实例一致，可避免。
    m_kmcDlKmsUri = param.get("kmsUri", "").asString();
    if (m_kmcDlKmsUri.empty() && !m_kmcKmsUri.empty()) {
        m_kmcDlKmsUri = m_kmcKmsUri;
    }
    m_kmcDlUserUri = param.get("userUri", "").asString();
    m_kmcDlToken = param.get("token", "").asString();
    m_kmcDlPassword = param.get("password", "").asString();
    m_kmcDlClientID = param.get("clientID", "").asString();
    m_kmcDlDeviceID = param.get("deviceID", "").asString();
    m_kmcDlKmsIP = param.get("kmsIP", "").asString();
    if (m_kmcDlKmsIP.empty() && !m_kmcKmsIP.empty()) {
        m_kmcDlKmsIP = m_kmcKmsIP;
    }
    m_kmcDlKmsPort = param.get("kmsPort", "").asString();
    if (m_kmcDlKmsPort.empty() && m_kmcKmsPort > 0) {
        m_kmcDlKmsPort = std::to_string(m_kmcKmsPort);
    }

    MSP_LOG_INFO << "KMC StartDownload: kmsUri=" << m_kmcDlKmsUri << ", userUri=" << m_kmcDlUserUri;

    try {
        auto result = g_kmcService->StartDownloadKeyMaterial(m_kmcDlKmsUri,
                                                             m_kmcDlUserUri,
                                                             m_kmcDlToken,
                                                             m_kmcDlPassword,
                                                             m_kmcDlClientID,
                                                             m_kmcDlDeviceID,
                                                             m_kmcDlKmsIP,
                                                             m_kmcDlKmsPort);
        rsp["success"] = result.success;
        rsp["data"] = result.data;
        if (!result.success) {
            MSP_LOG_ERROR << "KMC StartDownload failed: " << result.errorMessage;
            rsp["errorMessage"] = result.errorMessage;
            // 失败不置 g_kmcDownloadStarted，允许后续重新下载
        } else {
            g_kmcDownloadStarted = true;
            MSP_LOG_INFO << "KMC StartDownload success";
        }
    } catch (std::exception &e) {
        MSP_LOG_ERROR << "KMC StartDownload exception: " << e.what();
        rsp["success"] = false;
        rsp["errorMessage"] = std::string("KMC StartDownload exception: ") + e.what();
    } catch (...) {
        MSP_LOG_ERROR << "KMC StartDownload unknown exception";
        rsp["success"] = false;
        rsp["errorMessage"] = "KMC StartDownload unknown exception";
    }
    return 0;
}

// ============================================================================
// OnKmcStopDownload — 停止密钥材料下载
// ============================================================================
int KmcClient::OnKmcStopDownload(Json::Value &param, Json::Value &rsp)
{
    boost::mutex::scoped_lock guard(g_kmcMutex);

    // === 桩/透传模式（打桩测试）：跳过真实 KMC SDK 调用，直接返回桩成功 ===
    if (KmcPassthroughEnabled()) {
        std::string userUri = param.get("userUri", "").asString();
        MSP_LOG_INFO << "[KMC-STUB] OnKmcStopDownload: return stubbed success"
                        " (skip real KMC SDK), userUri="
                     << userUri;
        g_kmcDownloadStarted = false;  // 桩模式重置下载状态，允许再次启动
        rsp["success"] = true;
        rsp["data"] = true;
        return 0;
    }

    if (!g_kmcService || !g_kmcInited) {
        rsp["success"] = false;
        rsp["errorMessage"] = "KMC not initialized";
        return 0;
    }

    std::string userUri = param.get("userUri", "").asString();
    MSP_LOG_INFO << "KMC StopDownload: userUri=" << userUri;

    try {
        auto result = g_kmcService->StopDownloadKeyMaterial(userUri);
        rsp["success"] = result.success;
        rsp["data"] = result.data;
        if (!result.success) {
            MSP_LOG_ERROR << "KMC StopDownload failed: " << result.errorMessage;
            rsp["errorMessage"] = result.errorMessage;
        } else {
            g_kmcDownloadStarted = false;  // 停止成功后重置，允许再次启动下载
            MSP_LOG_INFO << "KMC StopDownload success";
        }
    } catch (std::exception &e) {
        MSP_LOG_ERROR << "KMC StopDownload exception: " << e.what();
        rsp["success"] = false;
        rsp["errorMessage"] = std::string("KMC StopDownload exception: ") + e.what();
    } catch (...) {
        MSP_LOG_ERROR << "KMC StopDownload unknown exception";
        rsp["success"] = false;
        rsp["errorMessage"] = "KMC StopDownload unknown exception";
    }
    return 0;
}

// ============================================================================
// OnKmcCreateSession — 创建加解密会话
// ============================================================================
int KmcClient::OnKmcCreateSession(Json::Value &param, Json::Value &rsp)
{
    // === 桩/透传模式（打桩测试）：跳过 KMC SDK 初始化检查，直接返回桩值 ===
    if (KmcPassthroughEnabled()) {
        MSP_LOG_INFO << "[KMC-STUB] OnKmcCreateSession: return stubbed success"
                        " (ignore KMC init state), userUri="
                     << param.get("userUri", "").asString();
        rsp["success"] = true;
        rsp["data"]["sessionId"] = static_cast<Json::UInt64>(0x1001);  // 桩固定 sessionId
        rsp["data"]["iKmsUri"] = param.get("kmsUri", "stub_iKmsUri").asString();
        rsp["data"]["rKmsUri"] = param.get("kmsUri", "stub_rKmsUri").asString();
        rsp["data"]["partialEncrypt"] = 0;
        return 0;
    }

    if (!g_kmcService || !g_kmcInited) {
        rsp["success"] = false;
        rsp["errorMessage"] = "KMC not initialized";
        return 0;
    }

    // 从 MSP_Config.ini 缓存填充 KMS 连接参数
    std::string kmsUri = param.get("kmsUri", "").asString();
    if (kmsUri.empty() && !m_kmcKmsUri.empty()) {
        kmsUri = m_kmcKmsUri;
    }
    std::string userUri = param["userUri"].asString();
    int type = param.get("type", 0).asInt();
    int scopeType = param.get("scopeType", 0).asInt();
    std::string mikey = param.get("mikey", "").asString();
    int ssrcv = param.get("ssrcv", 0).asInt();

    KMC::P2PInfo p2pInfo;
    if (param.isMember("p2pInfo") && !param["p2pInfo"].isNull()) {
        p2pInfo.initiatorUri = param["p2pInfo"]["initiatorUri"].asString();
        p2pInfo.receiverUri = param["p2pInfo"]["receiverUri"].asString();
        p2pInfo.iKmsUri = param["p2pInfo"].get("iKmsUri", "").asString();
        p2pInfo.rKmsUri = param["p2pInfo"].get("rKmsUri", "").asString();
        // MSP 端自动填充 iKmsUri / rKmsUri
        if (p2pInfo.iKmsUri.empty() && !m_kmcKmsUri.empty()) {
            p2pInfo.iKmsUri = m_kmcKmsUri;
        }
        if (p2pInfo.rKmsUri.empty() && !m_kmcKmsUri.empty()) {
            p2pInfo.rKmsUri = m_kmcKmsUri;
        }
    }

    KMC::GroupInfo groupInfo;
    if (param.isMember("groupInfo") && !param["groupInfo"].isNull()) {
        groupInfo.groupID = param["groupInfo"].get("groupID", "").asString();
        groupInfo.userUri = param["groupInfo"].get("userUri", "").asString();
        groupInfo.kmsUri = param["groupInfo"].get("kmsUri", "").asString();
    }

    KMC::SessionType sessionType = static_cast<KMC::SessionType>(type);
    KMC::ScopeType kmcScopeType = static_cast<KMC::ScopeType>(scopeType);

    MSP_LOG_INFO << "KMC CreateSession: userUri=" << userUri << ", type=" << type << ", scopeType=" << scopeType
                 << ", kmsUri=" << kmsUri;

    try {
        auto result =
            g_kmcService->CreateSession(kmsUri, userUri, sessionType, kmcScopeType, p2pInfo, groupInfo, mikey, ssrcv);
        rsp["success"] = result.success;
        if (result.success) {
            rsp["data"]["sessionId"] = static_cast<Json::UInt64>(result.data.sessionId);
            rsp["data"]["iKmsUri"] = result.data.iKmsUri;
            rsp["data"]["rKmsUri"] = result.data.rKmsUri;
            rsp["data"]["partialEncrypt"] = result.data.partialEncrypt;
            MSP_LOG_INFO << "KMC CreateSession success: sessionId=" << result.data.sessionId;
        } else {
            rsp["errorMessage"] = result.errorMessage;
            MSP_LOG_ERROR << "KMC CreateSession failed: " << result.errorMessage;
        }
    } catch (std::exception &e) {
        MSP_LOG_ERROR << "KMC CreateSession exception: " << e.what();
        rsp["success"] = false;
        rsp["errorMessage"] = std::string("KMC CreateSession exception: ") + e.what();
    } catch (...) {
        MSP_LOG_ERROR << "KMC CreateSession unknown exception";
        rsp["success"] = false;
        rsp["errorMessage"] = "KMC CreateSession unknown exception";
    }
    return 0;
}

// ============================================================================
// OnKmcReleaseSession — 释放加解密会话
// ============================================================================
int KmcClient::OnKmcReleaseSession(Json::Value &param, Json::Value &rsp)
{
    // === 桩/透传模式（打桩测试）：跳过 KMC SDK 初始化检查，直接返回桩值 ===
    if (KmcPassthroughEnabled()) {
        uint64_t sid = param["sessionId"].asUInt64();
        MSP_LOG_INFO << "[KMC-STUB] OnKmcReleaseSession: return stubbed success"
                        " (ignore KMC init state), sessionId="
                     << sid;
        rsp["success"] = true;
        return 0;
    }

    if (!g_kmcService || !g_kmcInited) {
        rsp["success"] = false;
        rsp["errorMessage"] = "KMC not initialized";
        return 0;
    }

    std::string userUri = param.get("userUri", "").asString();
    uint64_t sessionId = param["sessionId"].asUInt64();
    MSP_LOG_INFO << "KMC ReleaseSession: userUri=" << userUri << ", sessionId=" << sessionId;

    try {
        auto result = g_kmcService->ReleaseSession(userUri, sessionId);
        rsp["success"] = result.success;
        rsp["data"] = result.data;
        if (!result.success) {
            MSP_LOG_ERROR << "KMC ReleaseSession failed: " << result.errorMessage;
            rsp["errorMessage"] = result.errorMessage;
        } else {
            MSP_LOG_INFO << "KMC ReleaseSession success: sessionId=" << sessionId;
        }
    } catch (std::exception &e) {
        MSP_LOG_ERROR << "KMC ReleaseSession exception: " << e.what();
        rsp["success"] = false;
        rsp["errorMessage"] = std::string("KMC ReleaseSession exception: ") + e.what();
    } catch (...) {
        MSP_LOG_ERROR << "KMC ReleaseSession unknown exception";
        rsp["success"] = false;
        rsp["errorMessage"] = "KMC ReleaseSession unknown exception";
    }
    return 0;
}

// ============================================================================
// OnKmcGetMikey — 获取 MIKEY
// ============================================================================
int KmcClient::OnKmcGetMikey(Json::Value &param, Json::Value &rsp)
{
    // === 桩/透传模式（打桩测试）：跳过 KMC SDK 初始化检查，直接返回桩值 ===
    if (KmcPassthroughEnabled()) {
        uint64_t sid = param["sessionId"].asUInt64();
        MSP_LOG_INFO << "[KMC-STUB] OnKmcGetMikey: return stubbed mikey"
                        " (ignore KMC init state), sessionId="
                     << sid;
        rsp["success"] = true;
        rsp["data"]["mikey"] = std::string("STUB_MIKEY_") + std::to_string(sid);
        return 0;
    }

    if (!g_kmcService || !g_kmcInited) {
        rsp["success"] = false;
        rsp["errorMessage"] = "KMC not initialized";
        return 0;
    }

    uint64_t sessionId = param["sessionId"].asUInt64();
    MSP_LOG_INFO << "KMC GetMikey: sessionId=" << sessionId;

    try {
        auto result = g_kmcService->GetMikeyBySessionId(sessionId);
        rsp["success"] = result.success;
        if (result.success) {
            rsp["data"]["mikey"] = result.data.mikey;
            if (!result.data.mikey2.empty()) {
                rsp["data"]["mikey2"] = result.data.mikey2;
            }
            MSP_LOG_INFO << "KMC GetMikey success: sessionId=" << sessionId;
        } else {
            rsp["errorMessage"] = result.errorMessage;
            MSP_LOG_ERROR << "KMC GetMikey failed: " << result.errorMessage;
        }
    } catch (std::exception &e) {
        MSP_LOG_ERROR << "KMC GetMikey exception: " << e.what();
        rsp["success"] = false;
        rsp["errorMessage"] = std::string("KMC GetMikey exception: ") + e.what();
    } catch (...) {
        MSP_LOG_ERROR << "KMC GetMikey unknown exception";
        rsp["success"] = false;
        rsp["errorMessage"] = "KMC GetMikey unknown exception";
    }
    return 0;
}

// ============================================================================
// OnKmcCertRefresh — 证书刷新轮询开关
// ============================================================================
int KmcClient::OnKmcCertRefresh(Json::Value &param, Json::Value &rsp)
{
    // === 桩/透传模式（打桩测试）：跳过真实 KMC SDK 调用，直接返回桩成功 ===
    if (KmcPassthroughEnabled()) {
        std::string userUri = param.get("userUri", "").asString();
        MSP_LOG_INFO << "[KMC-STUB] OnKmcCertRefresh: return stubbed success"
                        " (skip real KMC SDK), userUri="
                     << userUri;
        rsp["success"] = true;
        rsp["data"] = true;
        return 0;
    }

    if (!g_kmcService || !g_kmcInited) {
        rsp["success"] = false;
        rsp["errorMessage"] = "KMC not initialized";
        return 0;
    }

    std::string userUri = param.get("userUri", "").asString();
    bool enable = param.get("enable", true).asBool();
    uint64_t certUpdatePeriod = param.get("certUpdatePeriod", Json::UInt64(15)).asUInt64();
    MSP_LOG_INFO << "KMC CertRefresh: userUri=" << userUri << ", enable=" << (enable ? "true" : "false")
                 << ", certUpdatePeriod=" << certUpdatePeriod;

    try {
        auto result = g_kmcService->CertRefreshPollingToggle(userUri, enable, certUpdatePeriod);
        rsp["success"] = result.success;
        rsp["data"] = result.data;
        if (!result.success) {
            MSP_LOG_ERROR << "KMC CertRefresh failed: " << result.errorMessage;
            rsp["errorMessage"] = result.errorMessage;
        } else {
            MSP_LOG_INFO << "KMC CertRefresh success";
        }
    } catch (std::exception &e) {
        MSP_LOG_ERROR << "KMC CertRefresh exception: " << e.what();
        rsp["success"] = false;
        rsp["errorMessage"] = std::string("KMC CertRefresh exception: ") + e.what();
    } catch (...) {
        MSP_LOG_ERROR << "KMC CertRefresh unknown exception";
        rsp["success"] = false;
        rsp["errorMessage"] = "KMC CertRefresh unknown exception";
    }
    return 0;
}

// ============================================================================
// OnKmcSetGmk — 存储群组 GMK
// ============================================================================
int KmcClient::OnKmcSetGmk(Json::Value &param, Json::Value &rsp)
{
    // === 桩/透传模式（打桩测试）：跳过真实 KMC SDK 调用，直接返回桩成功 ===
    if (KmcPassthroughEnabled()) {
        std::string userUri = param.get("userUri", "").asString();
        MSP_LOG_INFO << "[KMC-STUB] OnKmcSetGmk: return stubbed success"
                        " (skip real KMC SDK), userUri="
                     << userUri;
        rsp["success"] = true;
        rsp["data"] = true;
        return 0;
    }

    if (!g_kmcService || !g_kmcInited) {
        rsp["success"] = false;
        rsp["errorMessage"] = "KMC not initialized";
        return 0;
    }

    std::string kmsUri = param.get("kmsUri", "").asString();
    if (kmsUri.empty() && !m_kmcKmsUri.empty()) {
        kmsUri = m_kmcKmsUri;
    }
    std::string userUri = param.get("userUri", "").asString();

    // 解析 gmkList 为 GroupMikeyRequest 列表
    std::vector<KMC::GroupMikeyRequest> mikeys;
    const Json::Value &gmkList = param["gmkList"];
    if (gmkList.isArray()) {
        for (Json::ArrayIndex i = 0; i < gmkList.size(); ++i) {
            const Json::Value &item = gmkList[i];
            KMC::GroupMikeyRequest req;
            req.eTag = item.get("eTag", "").asString();
            req.groupId = item.get("groupId", "").asString();
            req.userUri = item.get("userUri", "").asString();
            req.mikey = item.get("mikey", "").asString();
            req.mikey2 = item.get("mikey2", "").asString();
            req.gmsUri = item.get("gmsUri", "").asString();
            mikeys.push_back(req);
        }
    }
    MSP_LOG_INFO << "KMC SetGmk: kmsUri=" << kmsUri << ", userUri=" << userUri << ", gmkCount=" << mikeys.size();

    try {
        auto result = g_kmcService->SetGmkList(kmsUri, userUri, mikeys);
        rsp["success"] = result.success;
        rsp["data"] = result.data;
        if (!result.success) {
            MSP_LOG_ERROR << "KMC SetGmk failed: " << result.errorMessage;
            rsp["errorMessage"] = result.errorMessage;
        } else {
            MSP_LOG_INFO << "KMC SetGmk success";
        }
    } catch (std::exception &e) {
        MSP_LOG_ERROR << "KMC SetGmk exception: " << e.what();
        rsp["success"] = false;
        rsp["errorMessage"] = std::string("KMC SetGmk exception: ") + e.what();
    } catch (...) {
        MSP_LOG_ERROR << "KMC SetGmk unknown exception";
        rsp["success"] = false;
        rsp["errorMessage"] = "KMC SetGmk unknown exception";
    }
    return 0;
}

// ============================================================================
// IsValidIPv4 — IPv4 地址校验
// ============================================================================
bool KmcClient::IsValidIPv4(const std::string &ip)
{
    std::regex ipv4Pattern(R"(^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$)");
    std::smatch match;
    if (!std::regex_match(ip, match, ipv4Pattern))
        return false;
    for (int i = 1; i <= 4; i++) {
        int octet = std::stoi(match[i].str());
        if (octet < 0 || octet > 255)
            return false;
    }
    return true;
}

// ============================================================================
// IsValidHost — 主机校验（IPv4 或域名，放宽支持域名）
// ============================================================================
bool KmcClient::IsValidHost(const std::string &host)
{
    // 先按 IPv4 校验
    std::regex ipv4Pattern(R"(^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$)");
    std::smatch match;
    if (std::regex_match(host, match, ipv4Pattern)) {
        for (int i = 1; i <= 4; i++) {
            int octet = std::stoi(match[i].str());
            if (octet < 0 || octet > 255)
                return false;
        }
        return true;
    }
    // 再按域名校验：点分隔标签（字母数字或连字符），末级至少 2 个字母
    std::regex domainPattern(R"(^([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$)");
    return std::regex_match(host, domainPattern);
}
