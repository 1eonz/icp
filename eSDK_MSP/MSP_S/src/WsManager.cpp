#include "WsManager.h"
#include "websocket/iListener.h"
#include "websocket/SslSession.h"
#include "websocket/NormalSession.h"
#include "websocket/SslListener.h"
#include "websocket/NormalListener.h"
#include "MsgDispatcher.h"
#include <boost/thread/thread.hpp>
#include <vector>
#include <windows.h>
#include <psapi.h>
#include <tlhelp32.h>
#include <fstream>
#include <string>
#include <unordered_map>
#include <cstdio>
#include "exception/CrashDumper.h"

#pragma comment(lib, "Psapi.lib")

// V1121.11(P2): 周期性句柄分类型统计，用于定位 Thread/Semaphore/File 句柄泄漏
#define MY_SystemExtendedHandleInformation 64
#define MY_ObjectTypesInformation 3
#define MY_STATUS_INFO_LENGTH_MISMATCH ((LONG)0xC0000004L)

typedef LONG (NTAPI *PFN_NtQuerySystemInformation)(ULONG, PVOID, ULONG, PULONG);
typedef LONG (NTAPI *PFN_NtQueryObject)(HANDLE, ULONG, PVOID, ULONG, PULONG);

typedef struct _MY_UNICODE_STRING {
    USHORT Length;
    USHORT MaximumLength;
    PWCH   Buffer;
} MY_UNICODE_STRING;

typedef struct _MY_OBJECT_TYPE_INFORMATION {
    MY_UNICODE_STRING TypeName;
    ULONG TotalNumberOfObjects;
    ULONG TotalNumberOfHandles;
    ULONG TotalPagedPoolUsage;
    ULONG TotalNonPagedPoolUsage;
    ULONG TotalNamePoolUsage;
    ULONG TotalHandleTableUsage;
    ULONG HighWaterNumberOfObjects;
    ULONG HighWaterNumberOfHandles;
    ULONG HighWaterPagedPoolUsage;
    ULONG HighWaterNonPagedPoolUsage;
    ULONG HighWaterNamePoolUsage;
    ULONG HighWaterHandleTableUsage;
    ULONG InvalidAttributes;
    GENERIC_MAPPING GenericMapping;
    ULONG ValidAccessMask;
    BOOLEAN SecurityRequired;
    BOOLEAN MaintainHandleCount;
    UCHAR   TypeIndex;
    CHAR    ReservedByte;
    ULONG PoolType;
    ULONG DefaultPagedPoolCharge;
    ULONG DefaultNonPagedPoolCharge;
} MY_OBJECT_TYPE_INFORMATION;

typedef struct _MY_OBJECT_TYPES_INFORMATION {
    ULONG NumberOfTypes;
    MY_OBJECT_TYPE_INFORMATION TypeInfo[1];
} MY_OBJECT_TYPES_INFORMATION;

typedef struct _MY_SYSTEM_HANDLE_TABLE_ENTRY_INFO_EX {
    PVOID     Object;
    ULONG_PTR UniqueProcessId;
    ULONG_PTR HandleValue;
    ULONG     GrantedAccess;
    USHORT    CreatorBackTraceIndex;
    USHORT    ObjectTypeIndex;
    ULONG     HandleAttributes;
    ULONG     Reserved;
} MY_SYSTEM_HANDLE_TABLE_ENTRY_INFO_EX;

typedef struct _MY_SYSTEM_HANDLE_INFORMATION_EX {
    ULONG_PTR NumberOfHandles;
    ULONG_PTR Reserved;
    MY_SYSTEM_HANDLE_TABLE_ENTRY_INFO_EX Handles[1];
} MY_SYSTEM_HANDLE_INFORMATION_EX;

static std::string FormatHandleTypeStats(DWORD& totalHandles)
{
    totalHandles = 0;
    HMODULE hNtdll = GetModuleHandleA("ntdll.dll");
    if (hNtdll == NULL) {
        MSP_LOG_WARNING << "[Monitor] FormatHandleTypeStats: GetModuleHandleA(ntdll.dll) failed";
        return std::string();
    }
    PFN_NtQueryObject pNtQueryObject =
        (PFN_NtQueryObject)GetProcAddress(hNtdll, "NtQueryObject");
    PFN_NtQuerySystemInformation pNtQuerySystemInformation =
        (PFN_NtQuerySystemInformation)GetProcAddress(hNtdll, "NtQuerySystemInformation");
    if (pNtQueryObject == NULL || pNtQuerySystemInformation == NULL) {
        MSP_LOG_WARNING << "[Monitor] FormatHandleTypeStats: resolve NtQueryObject/NtQuerySystemInformation failed";
        return std::string();
    }

    ULONG typesLen = 0;
    pNtQueryObject(NULL, MY_ObjectTypesInformation, NULL, 0, &typesLen);
    if (typesLen == 0) {
        typesLen = 64 * 1024;
    }
    // V1123.06(P1): NtQueryObject(0) only reports the required length with STATUS_INFO_LENGTH_MISMATCH;
    // the object-type table can grow between the probe and the real query, so retry with the
    // returned length instead of failing on the first mismatch (was the 185-times failure in V1123.05).
    std::vector<BYTE> typesBuf;
    LONG st = -1;
    for (int typesRetry = 0; typesRetry < 6; ++typesRetry) {
        typesBuf.resize((size_t)typesLen + 4096);
        ULONG queryLen = 0;
        st = pNtQueryObject(NULL, MY_ObjectTypesInformation, typesBuf.data(),
                            (ULONG)typesBuf.size(), &queryLen);
        if (st == MY_STATUS_INFO_LENGTH_MISMATCH) {
            typesLen = queryLen;
            continue;
        }
        break;
    }
    if (st < 0) {
        MSP_LOG_WARNING << "[Monitor] FormatHandleTypeStats: NtQueryObject(ObjectTypesInformation) failed, status:"
            << (long)st << " bufLen:" << (unsigned long)typesBuf.size();
        return std::string();
    }
    MY_OBJECT_TYPES_INFORMATION* pTypes = (MY_OBJECT_TYPES_INFORMATION*)typesBuf.data();
    std::unordered_map<USHORT, std::string> idx2name;
    // V1124.06(P0): ObjectTypesInformation 是"结构体 + 内联类型名字符串"的变长记录数组，
    // 不能按 &TypeInfo[i] 固定步长索引：第 2 条起会把类型名字符串当成 UNICODE_STRING 解析，
    // TypeName.Buffer 变成 0x4E/0x56 之类的野指针，std::wstring 构造时 memcpy 读越界导致进程崩溃
    // （V1124.05 两份 dmp：VCRUNTIME140!memcpy -> wstring::assign -> FormatHandleTypeStats）。
    // 现改为按 4 字节对齐的变长步进：recordSize = align4(sizeof(MY_OBJECT_TYPE_INFORMATION) + TypeName.MaximumLength)
    // （实测 Win10/11 内核返回的记录按 4 字节对齐，不对齐会整体错位）；
    // 同时用记录自带的 TypeIndex 作为映射键（实测从 2 开始，用 i+1 会整体错位一条），
    // 并校验名字范围必须落在本次查询缓冲内、Length 为偶数且不超过 MaximumLength。
    const BYTE* typesBegin = typesBuf.data();
    const BYTE* typesEnd = typesBegin + typesBuf.size();
    BYTE* typeCursor = const_cast<BYTE*>(typesBegin) + sizeof(ULONG);
    for (ULONG i = 0; i < pTypes->NumberOfTypes; ++i) {
        if (typeCursor + sizeof(MY_OBJECT_TYPE_INFORMATION) > typesEnd) {
            break;
        }
        MY_OBJECT_TYPE_INFORMATION* pType = (MY_OBJECT_TYPE_INFORMATION*)typeCursor;
        const BYTE* nameBegin = (const BYTE*)pType->TypeName.Buffer;
        bool nameValid = (pType->TypeName.Buffer != NULL)
            && (pType->TypeName.Length > 0)
            && ((pType->TypeName.Length & 1) == 0)
            && (pType->TypeName.Length <= pType->TypeName.MaximumLength)
            && (nameBegin >= typesBegin)
            && (nameBegin + pType->TypeName.Length <= typesEnd);
        if (nameValid) {
            std::wstring wname(pType->TypeName.Buffer, pType->TypeName.Length / sizeof(WCHAR));
            idx2name[(USHORT)pType->TypeIndex] = std::string(wname.begin(), wname.end());
        }
        size_t recordSize = sizeof(MY_OBJECT_TYPE_INFORMATION) + (size_t)pType->TypeName.MaximumLength;
        recordSize = (recordSize + 3) & ~(size_t)3;
        if (recordSize > (size_t)(typesEnd - typeCursor)) {
            break;
        }
        typeCursor += recordSize;
    }

    ULONG len = 1 << 20;
    std::vector<BYTE> buf;
    ULONG retLen = 0;
    st = -1;
    for (int retry = 0; retry < 6; ++retry) {
        buf.resize(len);
        st = pNtQuerySystemInformation(MY_SystemExtendedHandleInformation,
                                       buf.data(), (ULONG)buf.size(), &retLen);
        if (st == MY_STATUS_INFO_LENGTH_MISMATCH) {
            len = retLen + (1 << 16);
            continue;
        }
        break;
    }
    if (st < 0) {
        MSP_LOG_WARNING << "[Monitor] FormatHandleTypeStats: NtQuerySystemInformation(ExtendedHandleInformation) failed, status:"
            << (long)st << " retLen:" << (unsigned long)retLen;
        return std::string();
    }
    MY_SYSTEM_HANDLE_INFORMATION_EX* pHandles = (MY_SYSTEM_HANDLE_INFORMATION_EX*)buf.data();
    ULONG_PTR curPid = (ULONG_PTR)GetCurrentProcessId();
    std::unordered_map<std::string, DWORD> counts;
    for (ULONG_PTR i = 0; i < pHandles->NumberOfHandles; ++i) {
        if (pHandles->Handles[i].UniqueProcessId != curPid) {
            continue;
        }
        ++totalHandles;
        USHORT tIdx = pHandles->Handles[i].ObjectTypeIndex;
        std::unordered_map<USHORT, std::string>::iterator it = idx2name.find(tIdx);
        counts[(it != idx2name.end()) ? it->second : "Unknown"]++;
    }

    const char* order[] = { "Thread", "File", "Semaphore", "Event", "Mutant", "Section" };
    std::string result;
    char tmp[64] = { 0 };
    for (size_t i = 0; i < sizeof(order) / sizeof(order[0]); ++i) {
        snprintf(tmp, sizeof(tmp), "%s=%lu ", order[i], (unsigned long)counts[order[i]]);
        result += tmp;
    }
    snprintf(tmp, sizeof(tmp), "Total=%lu", (unsigned long)totalHandles);
    result += tmp;
    return result;
}

WsManager* WsManager::instance = nullptr;
std::atomic<long long> g_lastBusinessDispatchMs(0);

WsManager* WsManager::getInstance() {
	static std::once_flag s_flag;
	std::call_once(s_flag, [&]() {
		instance = new WsManager;
	});
	return instance;
}

WsManager::WsManager() : sslFlag(false)
, wssflowSslFlag(false)
, m_monitorStop(false)
{
	sslMap.clear();
	normalMap.clear();
	m_PortsslYuvListerSessionMap.clear();
	m_PortnormalYuvListerSessionMap.clear();

	m_PortpListenerMap.clear();
	ioMap.clear();
	m_PortpListenerThreadMap.clear();
	wssflowPortCidMap.clear();
	idleSessionSet.clear();

	// 9.3 启动资源打点线程，周期输出内存/句柄/线程/会话表规模
	m_monitorThread = std::thread([this]() { monitorLoop(); });
}

WsManager::~WsManager() {
	MSP_LOG_ENTER;
	m_monitorStop.store(true);
	if (m_monitorThread.joinable()) {
		m_monitorThread.join();
	}
	shutdownYuvListeners();
	instance = nullptr;
	MSP_LOG_EXIT;
}

void WsManager::AddSslSession(int cid, std::weak_ptr<SslSession> session)
{
	MSP_LOG_INFO << "AddSslSession cid: " << cid;
	sslMapLock.lock();
	auto it = sslMap.find(cid);
	if (it != sslMap.end()) {
		sslMap.erase(it);
	}
	sslMap.insert(std::make_pair(cid, session));
	sslMapLock.unlock();
}

void WsManager::AddSession(int cid, std::weak_ptr<NormalSession> session)
{
	MSP_LOG_INFO << "AddSession cid: " << cid;
	normalMapLock.lock();
	auto it = normalMap.find(cid);
	if (it != normalMap.end()) {
		normalMap.erase(it);
	}
	normalMap.insert(std::make_pair(cid, session));
	normalMapLock.unlock();
}

void WsManager::DeleteSession(int cid)
{
	if (sslFlag) {
		DelSslSession(cid);
	} else {
		DelNormalSession(cid);
	}
}

void WsManager::DelSslSession(int cid)
{
	sslMapLock.lock();
	auto it = sslMap.find(cid);
	if (it != sslMap.end()) {
		MSP_LOG_INFO << "DelSslSession cid: " << cid;
		sslMap.erase(it);
	}
	sslMapLock.unlock();
}

void WsManager::DelNormalSession(int cid)
{
	normalMapLock.lock();
	auto it = normalMap.find(cid);
	if (it != normalMap.end()) {
		MSP_LOG_INFO << "DeleteSession cid: " << cid;
		normalMap.erase(it);
	}
	normalMapLock.unlock();
}

MsgDispatcher* WsManager::getMsgDispatcher()
{
	int id = 0;
	MsgDispatcher* pMsgDispatcher = NULL;
	if (sslFlag) {
		sslMapLock.lock();
		auto it = sslMap.begin();
		while (it != sslMap.end()) {
			if(17803 == it->first){// 透传媒体数据的websocket通道
				MSP_LOG_INFO << "SslSession getMsgDispatcher cid[" << it->first << "] invalid.";
				it++;
				continue;
			}
			MSP_LOG_INFO << "SslSession getMsgDispatcher cid[" << it->first << "]";
			std::weak_ptr<SslSession> session = it->second;
			if (auto spt = session.lock()) {
				if (id <= it->first) {
					id = it->first;
					pMsgDispatcher = spt->getMsgDispatcher();
				}
			}
			else {
				MSP_LOG_INFO << "WsManager get sslSession MsgDispatcher failure, cid: " << it->first;
			}
			it++;
		}
		sslMapLock.unlock();
	}
	else {
		normalMapLock.lock();
		auto itNormal = normalMap.begin();
		while (itNormal != normalMap.end()) {
			MSP_LOG_INFO << "NormalSession getMsgDispatcher cid[" << itNormal->first << "]";
			std::weak_ptr<NormalSession> session = itNormal->second;
			if (auto spt = session.lock()) {
				if (id <= itNormal->first) {
					id = itNormal->first;
					pMsgDispatcher = spt->getMsgDispatcher();
				}
			}
			else {
				MSP_LOG_INFO << "WsManager get normalSession MsgDispatcher failure, cid: " << itNormal->first;
			}
			itNormal++;
		}
		normalMapLock.unlock();
	}
	return pMsgDispatcher;
}

std::weak_ptr<SslSession> WsManager::getSslSession(int cid)
{
	sslMapLock.lock();
	auto it = sslMap.find(cid);
	if (it != sslMap.end()) {
		sslMapLock.unlock();
		return it->second;
	} else {
		MSP_LOG_ERROR << "getSslSession failure, sslMap size: " << sslMap.size() << ", cid: " << cid;
	}
	sslMapLock.unlock();
	std::weak_ptr<SslSession> session;
	return session;
}

std::weak_ptr<NormalSession> WsManager::getNormalSession(int cid)
{
	normalMapLock.lock();
	auto it = normalMap.find(cid);
	if (it != normalMap.end()) {
		normalMapLock.unlock();
		return it->second;
	} else {
		MSP_LOG_ERROR << "getNormalSession failure, normalMap size: " << normalMap.size() << ", cid: " << cid;
	}
	normalMapLock.unlock();
	std::weak_ptr<NormalSession> session;
	return session;
}

bool WsManager::hasYuvSession(int iPort)
{
	if (-1 == iPort) {
		return false;
	}
	if (true == wssflowSslFlag) {
		std::weak_ptr<SslSession> session = this->getSslYuvSession(iPort);
		return (false == session.expired());
	}
	else {
		std::weak_ptr<NormalSession> session = this->getNormalYuvSession(iPort);
		return (false == session.expired());
	}
}

void WsManager::send(int cid, const std::string& str)
{
	if (sslFlag) {
		std::weak_ptr<SslSession> session = this->getSslSession(cid);
		if (auto spt = session.lock()) {
			spt->send(str);
		} else {
			MSP_LOG_INFO << "send ssl failure cid: " << cid;
		}
	} else {
		std::weak_ptr<NormalSession> session = this->getNormalSession(cid);
		if (auto spt = session.lock()) {
			spt->send(str);
		} else {
			MSP_LOG_INFO << "send failure cid: " << cid;
		}
	}
}

void WsManager::asyncSend(int cid, int length, unsigned char *buf)
{
	if (sslFlag) {
		std::weak_ptr<SslSession> session = this->getSslSession(cid);
		if (auto spt = session.lock()) {
			spt->sendBuf(buf, length);
		} else {
			MSP_LOG_INFO << "send ssl failure cid: " << cid;
		}
	}
	else {
		std::weak_ptr<NormalSession> session = this->getNormalSession(cid);
		if (auto spt = session.lock()) {
			spt->sendBuf(buf, length);
		} else {
			MSP_LOG_INFO << "send failure cid: " << cid;
		}
	}
}

int WsManager::getHasSendingMeidaPacketsCount(int bid) {
	if (sslFlag) {
		std::weak_ptr<SslSession> session = this->getSslSession(bid);
		if (auto spt = session.lock()) {
			return spt->getWillSendPacketsCount();
		}
		else {
			MSP_LOG_INFO << "getHasSendingMeidaPacketsCount failure bid: " << bid;
			return -1;
		}
	}
	else {
		std::weak_ptr<NormalSession> session = this->getNormalSession(bid);
		if (auto spt = session.lock()) {
			return spt->getWillSendPacketsCount();
		}
		else {
			MSP_LOG_INFO << "getHasSendingMeidaPacketsCount failure bid: " << bid;
			return -1;
		}
	}
}


 
int WsManager::getHasSendingPacketsCount(int iPort) {
	if (true == wssflowSslFlag) {
		std::weak_ptr<SslSession> session = this->getSslYuvSession(iPort);
		if (auto spt = session.lock()) {
			return spt->getWillSendPacketsCount();
		}
		else {
			MSP_LOG_DEBUG << "getHasSendingPacketsCount failure, iPort: " << iPort;
			return -1;
		}
	}
	else {
		std::weak_ptr<NormalSession> session = this->getNormalYuvSession(iPort);
		if (auto spt = session.lock()) {
			return spt->getWillSendPacketsCount();
		}
		else {
			MSP_LOG_DEBUG << "getHasSendingPacketsCount failure, iPort: " << iPort;
			return -1;
		}
	}
 
}
 
bool WsManager::sendFlow(int iPort, unsigned char *buf, int length, std::shared_ptr<void> keepAlive)
{
	if (true == wssflowSslFlag) {
		std::weak_ptr<SslSession> session = this->getSslYuvSession(iPort);
		if (auto spt = session.lock()) {
			spt->sendBuf(buf, length, false, keepAlive);
			return true;
		}
		MSP_LOG_INFO << "send wssflow ssl failure, iPort: " << iPort;
		return false;
	}
	else {
		std::weak_ptr<NormalSession> session = this->getNormalYuvSession(iPort);
		if (auto spt = session.lock()) {
			spt->sendBuf(buf, length, false, keepAlive);
			return true;
		}
		MSP_LOG_INFO << "send wssflow failure, iPort: " << iPort;
		return false;
	}
}
 
void WsManager::closeSession(int cid)
{
	int iPort = -1;
	auto itPortMap = wssflowPortCidMap.begin();
	while (itPortMap != wssflowPortCidMap.end()) {
		if (cid == itPortMap->second) {
			iPort = itPortMap->first;
			break;
		}
		itPortMap++;
	}
	if (sslFlag) {
		std::weak_ptr<SslSession> session = this->getSslYuvSession(iPort);
		if (auto spt = session.lock()) {
			spt->close();
		}
		else {
			MSP_LOG_INFO << "close wssflow ssl failure, cid: " << cid;
		}
	}
	else {
		std::weak_ptr<NormalSession> session = this->getNormalYuvSession(iPort);
		if (auto spt = session.lock()) {
			spt->close();
		}
		else {
			MSP_LOG_INFO << "close wssflow failure, cid: " << cid;
		}
	}
}

void WsManager::closeSslSession(int cid)
{
	if (sslFlag) {
		std::weak_ptr<SslSession> session = this->getSslSession(cid);
		if (auto spt = session.lock()) {
			spt->close();
		}
		else {
			MSP_LOG_INFO << "close wssflow ssl failure, cid: " << cid;
		}
	}
	else {
		std::weak_ptr<NormalSession> session = this->getNormalSession(cid);
		if (auto spt = session.lock()) {
			spt->close();
		}
		else {
			MSP_LOG_INFO << "close wssflow failure, cid: " << cid;
		}
	}
}

void WsManager::sendAll(const std::string& str)
{
	sslMapLock.lock();
	auto it = sslMap.begin();
	while (it != sslMap.end()) {
		MSP_LOG_INFO << "SslSession cid[" << it->first << "], send msg:" << str;
		std::weak_ptr<SslSession> session = it->second;
		if (auto spt = session.lock()) {
			spt->send(str);
		}
		else {
			MSP_LOG_INFO << "send ssl failure, cid: " << it->first;
		}
		it++;
	}
	sslMapLock.unlock();
	normalMapLock.lock();
	auto itNormal = normalMap.begin();
	while (itNormal != normalMap.end()) {
		MSP_LOG_INFO << "NormalSession cid[" << itNormal->first << "], send msg:" << str;
		std::weak_ptr<NormalSession> session = itNormal->second;
		if (auto spt = session.lock()) {
			spt->send(str);
		}
		else {
			MSP_LOG_INFO << "send normal socket failure, cid: " << itNormal->first;
		}
		itNormal++;
	}
	normalMapLock.unlock();
}

std::weak_ptr<SslSession> WsManager::getSslYuvSession(int iPort)
{
	m_PortsslYuvListerSessionMapLock.lock();
	auto it = m_PortsslYuvListerSessionMap.find(iPort);
	if (it != m_PortsslYuvListerSessionMap.end()) {
		m_PortsslYuvListerSessionMapLock.unlock();
		return it->second;
	}
	m_PortsslYuvListerSessionMapLock.unlock();
	std::weak_ptr<SslSession> session;
	return session;
}

std::weak_ptr<NormalSession> WsManager::getNormalYuvSession(int iPort)
{
	m_PortnormalYuvListerSessionMapLock.lock();
	auto it = m_PortnormalYuvListerSessionMap.find(iPort);
	if (it != m_PortnormalYuvListerSessionMap.end()) {
		m_PortnormalYuvListerSessionMapLock.unlock();
		return it->second;
	}
	m_PortnormalYuvListerSessionMapLock.unlock();
	std::weak_ptr<NormalSession> session;
	return session;
}

void WsManager::AddSslYuvSession(int iPort, std::shared_ptr<SslSession> pSession)
{
	MSP_LOG_DEBUG << "[KeyPath] AddSslYuvSession enter, port:" << iPort;
	// 9.2 端口与会话绑定收敛到同一把端口锁，避免与ReleaseYuvSession交错产生间隙
	std::lock_guard<std::mutex> portGuard(yuvPortLock);
	m_PortsslYuvListerSessionMapLock.lock();
	auto it = m_PortsslYuvListerSessionMap.find(iPort);
	if (it != m_PortsslYuvListerSessionMap.end()) {
		m_PortsslYuvListerSessionMap.erase(it);
	}
	m_PortsslYuvListerSessionMap.insert(std::make_pair(iPort, pSession));
	m_PortsslYuvListerSessionMapLock.unlock();
	MSP_LOG_INFO << "AddSslYuvSession Port: " << iPort;
	MSP_LOG_DEBUG << "[KeyPath] AddSslYuvSession exit, port:" << iPort;
}

void WsManager::AddNormalYuvSession(int iPort, std::shared_ptr<NormalSession> pSession)
{
	MSP_LOG_DEBUG << "[KeyPath] AddNormalYuvSession enter, port:" << iPort;
	std::lock_guard<std::mutex> portGuard(yuvPortLock);
	m_PortnormalYuvListerSessionMapLock.lock();
	auto it = m_PortnormalYuvListerSessionMap.find(iPort);
	if (it != m_PortnormalYuvListerSessionMap.end()) {
		m_PortnormalYuvListerSessionMap.erase(it);
	}
	m_PortnormalYuvListerSessionMap.insert(std::make_pair(iPort, pSession));
	m_PortnormalYuvListerSessionMapLock.unlock();
	MSP_LOG_INFO << "AddNormalYuvSession Port: " << iPort;
	MSP_LOG_DEBUG << "[KeyPath] AddNormalYuvSession exit, port:" << iPort;
}

std::shared_ptr<iListener> WsManager::AddYuvListener(int cid, int &port)
{
	port = -1;
	std::unique_lock<std::mutex> portGuard(yuvPortLock);
	MSP_LOG_DEBUG << "[KeyPath] AddYuvListener enter, cid:" << cid;

	std::shared_ptr<iListener> listener = nullptr;

	// 端口固定从17805开始向上查找最低空闲端口：优先复用已创建监听的低位端口，
	// 避免轮转分配导致空闲端口不复用、直到50个端口都建立监听。
	for (int iOffset = 0; iOffset < MAX_LISTEN_PORT_TRY_COUNT; iOffset++) {
		int iPort = YUVSTREAM_LISTEN_START_PORT_ID + iOffset;

		// 端口仍被活跃窗口占用，检查下一个
		if (wssflowPortCidMap.find(iPort) != wssflowPortCidMap.end()) {
			continue;
		}

		// 端口空闲：listener创建后常驻，只要仍有效就直接复用，不再重复创建io
		auto itListenerMap = m_PortpListenerMap.find(iPort);
		if (itListenerMap != m_PortpListenerMap.end()) {
			if (itListenerMap->second && true == itListenerMap->second->isSuccess()) {
				idleSessionSet.erase(iPort);
				wssflowPortCidMap.insert(std::make_pair(iPort, cid));
				port = iPort;
				MSP_LOG_INFO << "Reuse wssflow listener cid:" << cid << " port:" << iPort;
				MSP_LOG_DEBUG << "[KeyPath] AddYuvListener exit(reuse), cid:" << cid << ", port:" << iPort;
				return itListenerMap->second;
			}

			// listener异常：移除并回收其io/线程；join必须在释放端口锁之后，避免与accept线程互锁
			MSP_LOG_INFO << "Remove invalid wssflow listener port:" << iPort;
			m_PortpListenerMap.erase(itListenerMap);
			std::shared_ptr<std::thread> deadThread;
			std::shared_ptr<boost::asio::io_context> deadIoc;
			auto itThread = m_PortpListenerThreadMap.find(iPort);
			if (itThread != m_PortpListenerThreadMap.end()) {
				deadThread = itThread->second;
				m_PortpListenerThreadMap.erase(itThread);
			}
			auto itIoc = ioMap.find(iPort);
			if (itIoc != ioMap.end()) {
				deadIoc = itIoc->second;
				ioMap.erase(itIoc);
			}
			portGuard.unlock();
			if (deadIoc) {
				deadIoc->stop();
			}
			if (deadThread && deadThread->joinable()) {
				deadThread->join();
			}
			portGuard.lock();
		}

		// 该空闲端口还没有有效listener，创建一次并常驻复用
		std::shared_ptr<boost::asio::io_context> iocc = std::make_shared<boost::asio::io_context>(1);
		if (true == wssflowSslFlag) {
			MSP_LOG_INFO << "AddSslWssflowListener cid:" << cid << " port:" << iPort;
			listener = std::make_shared<SslListener>("127.0.0.1", (unsigned short)iPort, *iocc);
		}
		else {
			MSP_LOG_INFO << "AddNormalWssflowListener cid:" << cid << " port:" << iPort;
			listener = std::make_shared<NormalListener>("127.0.0.1", (unsigned short)iPort, *iocc);
		}
		if (nullptr == listener || false == listener->isSuccess()) {
			MSP_LOG_ERROR << "AddWssflowListener failure, cid:" << cid << ", port:" << iPort;
			listener = nullptr;
			continue;
		}
		listener->setType(LISTENER_TYPE_YUVSTREAM);
		listener->setCid(iPort);
		wssflowPortCidMap.insert(std::make_pair(iPort, cid));

		// 9.2 监听线程由管理器统一持有，进程退出时join，不再detach
		std::shared_ptr<std::thread> pwsThread = std::make_shared<std::thread>(
			[listener, iocc, iPort]() {
				MSP_LOG_INFO << "Start yuv listener thread, port:" << iPort << ", tid:" << GetCurrentThreadId();
				listener->run();
				iocc->run();
				MSP_LOG_INFO << "[ThreadExit] yuv listener thread exit, port:" << iPort << ", tid:" << GetCurrentThreadId();
			});
		m_PortpListenerThreadMap.insert(std::make_pair(iPort, pwsThread));
		m_PortpListenerMap.insert(std::make_pair(iPort, listener));
		ioMap.insert(std::make_pair(iPort, iocc));
		port = iPort;
		MSP_LOG_INFO << "AddWssflowListener over cid: " << cid << ", port: " << iPort;
		MSP_LOG_DEBUG << "[KeyPath] AddYuvListener exit(create), cid:" << cid << ", port:" << iPort;
		return listener;
	}

	MSP_LOG_ERROR << "AddYuvListener failure, no idle wssflow port in ["
		<< YUVSTREAM_LISTEN_START_PORT_ID << ", " << YUVSTREAM_LISTEN_END_PORT_ID << "], cid:" << cid;
	MSP_LOG_DEBUG << "[KeyPath] AddYuvListener exit(failed), cid:" << cid;
	return listener;
}

void WsManager::ReleaseYuvSession(int cid)
{
	MSP_LOG_DEBUG << "[KeyPath] ReleaseYuvSession enter, cid:" << cid;
	std::lock_guard<std::mutex> portGuard(yuvPortLock);
	int iPort = getSessionPortInner(cid);
	auto itPortMap = wssflowPortCidMap.find(iPort);
	if (itPortMap != wssflowPortCidMap.end()) {
		MSP_LOG_INFO << "ReleaseYuvSession wssflowPort:" << iPort << " cid: " << cid;
		wssflowPortCidMap.erase(itPortMap);
		idleSessionSet.insert(iPort);
	}
	else {
		// cid未占用端口（重复释放或创建前失败），保持幂等并记录便于核对
		MSP_LOG_INFO << "ReleaseYuvSession ignored, cid:" << cid << " has no wssflow port";
	}
	std::shared_ptr<SslSession> sslRelease;
	std::shared_ptr<NormalSession> normalRelease;
	if (true == wssflowSslFlag) {
		m_PortsslYuvListerSessionMapLock.lock();
		auto it = m_PortsslYuvListerSessionMap.find(iPort);
		if (it != m_PortsslYuvListerSessionMap.end()) {
			MSP_LOG_INFO << "Release SslWssflowSession cid: " << cid << ", port: " << iPort;
			sslRelease = it->second.lock();
			m_PortsslYuvListerSessionMap.erase(it);
		}
		m_PortsslYuvListerSessionMapLock.unlock();
	}
	else {
		m_PortnormalYuvListerSessionMapLock.lock();
		auto it = m_PortnormalYuvListerSessionMap.find(iPort);
		if (it != m_PortnormalYuvListerSessionMap.end()) {
			MSP_LOG_INFO << "Release NormalWssflowSession cid: " << cid << ", port: " << iPort;
			normalRelease = it->second.lock();
			m_PortnormalYuvListerSessionMap.erase(it);
		}
		m_PortnormalYuvListerSessionMapLock.unlock();
	}
	// V1121.09(P2-8): 释放时主动 close，避免会话挂起在 async_read 上自持而无法析构(句柄滞留)
	if (sslRelease) {
		try {
			sslRelease->close();
		}
		catch (...) {
		}
	}
	if (normalRelease) {
		try {
			normalRelease->close();
		}
		catch (...) {
		}
	}
	MSP_LOG_DEBUG << "[KeyPath] ReleaseYuvSession exit, cid:" << cid;
}

void WsManager::DeleteYuvListener(int cid)
{
	MSP_LOG_INFO << "DeleteYuvListener cid: " << cid;
	// 9.2 监听端口常驻复用：删除窗口只解除端口与会话绑定，不停止listener，也不销毁io
	ReleaseYuvSession(cid);
}

void WsManager::DeleteAllYuvListener()
{
	std::lock_guard<std::mutex> portGuard(yuvPortLock);
	auto itPortMap = wssflowPortCidMap.begin();
	while (itPortMap != wssflowPortCidMap.end()) {
		MSP_LOG_INFO << "wssflowPortCidMap Delete wssflowPort:" << itPortMap->first << " cid: " << itPortMap->second;
		idleSessionSet.insert(itPortMap->first);
		wssflowPortCidMap.erase(itPortMap++);
	}
	m_PortnormalYuvListerSessionMapLock.lock();
	m_PortnormalYuvListerSessionMap.clear();
	m_PortnormalYuvListerSessionMapLock.unlock();
	m_PortsslYuvListerSessionMapLock.lock();
	m_PortsslYuvListerSessionMap.clear();
	m_PortsslYuvListerSessionMapLock.unlock();
}

int WsManager::getSessionPort(int cid)
{
	std::lock_guard<std::mutex> portGuard(yuvPortLock);
	return getSessionPortInner(cid);
}

int WsManager::getSessionPortInner(int cid)
{
	int iPort = -1;
	auto itPortMap = wssflowPortCidMap.begin();
	while (itPortMap != wssflowPortCidMap.end()) {
		if (cid == itPortMap->second) {
			iPort = itPortMap->first;
			break;
		}
		itPortMap++;
	}
	return iPort;
}

void WsManager::boradcastMsgToSelf(std::string strMsg)
{
	if (sslFlag) {
		sslMapLock.lock();
		auto it = sslMap.begin();
		if (it != sslMap.end()) {
			MSP_LOG_INFO << "get sslSession boradcastMsgToSelf, cid: " << it->first;
			std::weak_ptr<SslSession> session = it->second;
			if (auto spt = session.lock()) {
				spt->boradcastMsgToSelf(strMsg);
			}
			else {
				MSP_LOG_INFO << "boradcastMsgToSelf failure, session is null.";
			}
			it++;
		}
		sslMapLock.unlock();
	}
	else {
		normalMapLock.lock();
		auto it = normalMap.begin();
		if (it != normalMap.end()) {
			MSP_LOG_INFO << "get normalSession boradcastMsgToSelf, cid: " << it->first;
			std::weak_ptr<NormalSession> session = it->second;
			if (auto spt = session.lock()) {
				spt->boradcastMsgToSelf(strMsg);
			}
			else {
				MSP_LOG_INFO << "boradcastMsgToSelf failure, session is null.";
			}
			it++;
		}
		normalMapLock.unlock();
	}
}

void WsManager::monitorLoop()
{
	MSP_LOG_INFO << "[Monitor] resource monitor thread start, tid:" << GetCurrentThreadId();
	while (!m_monitorStop.load()) {
		for (int i = 0; i < 60 && !m_monitorStop.load(); ++i) {
			Sleep(1000);
		}
		if (m_monitorStop.load()) {
			break;
		}

		PROCESS_MEMORY_COUNTERS_EX pmc;
		ZeroMemory(&pmc, sizeof(pmc));
		pmc.cb = sizeof(pmc);
		bool bMemOk = (TRUE == GetProcessMemoryInfo(GetCurrentProcess(), (PROCESS_MEMORY_COUNTERS*)&pmc, sizeof(pmc)));

		DWORD handleCount = 0;
		GetProcessHandleCount(GetCurrentProcess(), &handleCount);

		// V1121.11(P2): 周期性句柄分类型统计 + 阈值告警
		DWORD typedHandleTotal = 0;
		std::string handleTypeStats = FormatHandleTypeStats(typedHandleTotal);
		if (handleTypeStats.empty()) {
			handleTypeStats = "fallback:procHandles=" + std::to_string(handleCount)
				+ ",typedTotal=" + std::to_string(typedHandleTotal);
		}

		int threadCount = 0;
		HANDLE hSnap = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
		if (INVALID_HANDLE_VALUE != hSnap) {
			THREADENTRY32 te;
			ZeroMemory(&te, sizeof(te));
			te.dwSize = sizeof(te);
			if (Thread32First(hSnap, &te)) {
				do {
					if (te.th32OwnerProcessID == GetCurrentProcessId()) {
						++threadCount;
					}
				} while (Thread32Next(hSnap, &te));
			}
			CloseHandle(hSnap);
		}

		size_t sslYuvSize = 0;
		size_t normalYuvSize = 0;
		size_t idleSize = 0;
		size_t portCidSize = 0;
		size_t listenerSize = 0;
		{
			std::lock_guard<std::mutex> portGuard(yuvPortLock);
			idleSize = idleSessionSet.size();
			portCidSize = wssflowPortCidMap.size();
			listenerSize = m_PortpListenerMap.size();
		}
		{
			std::lock_guard<std::mutex> lk(m_PortsslYuvListerSessionMapLock);
			sslYuvSize = m_PortsslYuvListerSessionMap.size();
		}
		{
			std::lock_guard<std::mutex> lk(m_PortnormalYuvListerSessionMapLock);
			normalYuvSize = m_PortnormalYuvListerSessionMap.size();
		}

		static unsigned long long lastHandles = 0;
		static int lastThreads = 0;
		static unsigned long long lastPrivateBytes = 0;
		static int frozenCycles = 0;
		static bool hangDumpDone = false;

		unsigned long long curPrivateBytes = bMemOk ? (unsigned long long)pmc.PrivateUsage : 0;
		bool countersFrozen = (lastHandles == handleCount && lastThreads == threadCount
			&& lastPrivateBytes == curPrivateBytes);
		if (countersFrozen && (portCidSize + sslYuvSize + normalYuvSize) > 0) {
			++frozenCycles;
		}
		else {
			frozenCycles = 0;
			hangDumpDone = false;
		}
		lastHandles = handleCount;
		lastThreads = threadCount;
		lastPrivateBytes = curPrivateBytes;

		if (frozenCycles >= 3 && !hangDumpDone) {
			hangDumpDone = true;
			MSP_LOG_ERROR << "[Monitor] counters frozen for " << frozenCycles
				<< " cycles, write hang dump for offline analysis";
			WriteHangDump("MSP_S resource counters frozen");
		}

		// V1121.09(P1-6): 业务心跳文件，供 MSP_D 依据 mtime 判定并重启
		// V1123.03(P0): harden business heartbeat file - atomic replace + retry + error log.
		// Content carries tick/pid/session count so MSP_D can validate a real refresh, not only mtime.
		// V1123.06(P1): heartbeat is a liveness signal and MUST be refreshed unconditionally each cycle.
		// Gating it on frozenCycles/session-count stopped the refresh exactly when business was suspected
		// frozen, which conflated "process hung" with "heartbeat intentionally skipped" for MSP_D.
		{
			std::string hbPath = "./log/MSP_S_heartbeat.txt";
			char hbAbsBuf[MAX_PATH] = { 0 };
			if (GetFullPathNameA(hbPath.c_str(), MAX_PATH, hbAbsBuf, NULL) > 0) {
				hbPath = hbAbsBuf;
			}
			std::string hbContent = std::to_string((unsigned long long)GetTickCount64())
				+ " pid=" + std::to_string((unsigned long)GetCurrentProcessId())
				+ " sess=" + std::to_string((unsigned long)(sslYuvSize + normalYuvSize));
			bool hbOk = false;
			DWORD hbErr = 0;
			for (int hbRetry = 0; hbRetry < 3 && !hbOk; ++hbRetry) {
				std::string hbTmp = hbPath + ".tmp";
				FILE* fp = std::fopen(hbTmp.c_str(), "wb");
				if (fp == NULL) {
					hbErr = GetLastError();
					Sleep(10);
					continue;
				}
				size_t written = std::fwrite(hbContent.c_str(), 1, hbContent.size(), fp);
				std::fflush(fp);
				std::fclose(fp);
				if (written != hbContent.size()) {
					hbErr = GetLastError();
					DeleteFileA(hbTmp.c_str());
					Sleep(10);
					continue;
				}
				if (MoveFileExA(hbTmp.c_str(), hbPath.c_str(), MOVEFILE_REPLACE_EXISTING)) {
					hbOk = true;
				} else {
					hbErr = GetLastError();
					DeleteFileA(hbTmp.c_str());
					Sleep(10);
				}
			}
			if (!hbOk) {
				static int hbFailCount = 0;
				++hbFailCount;
				MSP_LOG_ERROR << "[Monitor] heartbeat write failed, path:" << hbPath
					<< " err:" << hbErr << " failCount:" << hbFailCount;
				if (hbFailCount >= 3 && !hangDumpDone) {
					hangDumpDone = true;
					MSP_LOG_ERROR << "[Monitor] heartbeat write failed " << hbFailCount
						<< " times, write hang dump for offline analysis";
					WriteHangDump("MSP_S heartbeat write failed");
				}
			}
		}

		long long bLast = g_lastBusinessDispatchMs.load();
		long long bIdleMs = (bLast > 0) ? ((long long)GetTickCount64() - bLast) : 0;

		MSP_LOG_INFO << "[Monitor][60s] pid:" << GetCurrentProcessId()
			<< " PrivateBytesKB:" << (bMemOk ? (pmc.PrivateUsage / 1024) : 0)
			<< " WorkingSetKB:" << (bMemOk ? (pmc.WorkingSetSize / 1024) : 0)
			<< " handles:" << handleCount
			<< " threads:" << threadCount
			<< " sslYuvSessions:" << sslYuvSize
			<< " normalYuvSessions:" << normalYuvSize
			<< " activePorts:" << portCidSize
			<< " idlePorts:" << idleSize
			<< " listeners:" << listenerSize
			<< " frozenCycles:" << frozenCycles
			<< " bizIdleMs:" << bIdleMs
			<< " handleTypes:[" << handleTypeStats << "]";
		// V1123.03(P1): memory pressure alert near the 32-bit 2GB limit
		if (bMemOk) {
			unsigned long long pbBytes = (unsigned long long)pmc.PrivateUsage;
			if (pbBytes > (1800ULL << 20)) {
				MSP_LOG_ERROR << "[Monitor] PrivateBytes CRITICAL: " << (pbBytes >> 20)
					<< "MB near 32-bit 2GB limit, sessions:" << (sslYuvSize + normalYuvSize);
			} else if (pbBytes > (1600ULL << 20)) {
				MSP_LOG_WARNING << "[Monitor] PrivateBytes high: " << (pbBytes >> 20)
					<< "MB, sessions:" << (sslYuvSize + normalYuvSize);
			}
		}
		// V1123.03(P2): graded handle-count alert (early warning before 10000)
		if (handleCount > 9000) {
			MSP_LOG_ERROR << "[Monitor] handle count CRITICAL: " << handleCount
				<< " handleTypes:[" << handleTypeStats << "]";
		} else if (handleCount > 8000) {
			MSP_LOG_WARNING << "[Monitor] handle count high: " << handleCount
				<< " handleTypes:[" << handleTypeStats << "]";
		}
		// V1123.03(P1): zero-session diagnostic while business is still active
		{
			static bool hbHadSession = false;
			size_t totalSess = sslYuvSize + normalYuvSize;
			if (totalSess > 0) {
				hbHadSession = true;
			} else if (hbHadSession && bIdleMs < 300000) {
				MSP_LOG_WARNING << "[Monitor] no active YUV session while business active, bizIdleMs:" << bIdleMs
					<< " activePorts:" << portCidSize << " listeners:" << listenerSize;
			}
		}
	}
	MSP_LOG_INFO << "[ThreadExit] resource monitor thread exit, tid:" << GetCurrentThreadId();
}

void WsManager::shutdownYuvListeners()
{
	std::vector<std::shared_ptr<iListener>> listeners;
	std::vector<std::shared_ptr<boost::asio::io_context>> iocs;
	std::vector<std::shared_ptr<std::thread>> threads;
	{
		std::lock_guard<std::mutex> portGuard(yuvPortLock);
		for (auto &kv : m_PortpListenerMap) {
			listeners.push_back(kv.second);
		}
		for (auto &kv : ioMap) {
			iocs.push_back(kv.second);
		}
		for (auto &kv : m_PortpListenerThreadMap) {
			threads.push_back(kv.second);
		}
		m_PortpListenerMap.clear();
		ioMap.clear();
		m_PortpListenerThreadMap.clear();
		wssflowPortCidMap.clear();
		idleSessionSet.clear();
	}

	for (auto &p : listeners) {
		if (p) {
			try {
				p->close_Listener();
			}
			catch (...) {
			}
		}
	}
	for (auto &p : iocs) {
		if (p) {
			p->stop();
		}
	}
	for (auto &p : threads) {
		if (p && p->joinable()) {
			p->join();
		}
	}
	MSP_LOG_INFO << "[ThreadExit] all yuv listener threads stopped";
}
