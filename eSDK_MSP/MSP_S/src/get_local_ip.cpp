#include <stdio.h>
#include <WinSock2.h>
#include <WS2tcpip.h>
#include <iphlpapi.h>
#include <malloc.h>
#include <stdlib.h>
#include <string.h>
#include <mmsystem.h>
#include <sysinfoapi.h>
#include "msp_common_def.h"
#include "logsrv.h"
#include "securec.h"
#include <thread>
#include "CWireShark.h"

#pragma comment(lib, "iphlpapi.lib")
#pragma comment(lib, "WS2_32.lib")
#pragma comment(lib, "Winmm.lib")

static const char *ORIGINAL_INIT_IP = "0.0.0.0";
static const char *ORIGINAL_LOCAL_IP = "127.0.0.1";
#define LOCAL_IP_LENGTH (20)
const int directoryLength = 256;
const int lineMaxLen = 1024;

// IP数据包头结构      8位1字节   共20字节
typedef struct IPHeader {
    unsigned int m_HDlen : 4;          // 4位首部长度
    unsigned int version : 4;          // 4位版本号
    unsigned char m_byTOS;             // 8服务类型
    unsigned short m_byTotalLen;       // 16总长度
    unsigned short m_usID;             // 16标识
    unsigned short m_usFlagFragOffset; // 3位标识+13位片偏移
    unsigned char m_byTTL;             // 8TTL
    unsigned char byProtocol;          // 8位协议
    unsigned short m_usHChecksum;      // 16位首部检验和
    unsigned int m_ulSrcIP;            // 32源IP地址
    unsigned int m_ulDestIP;           // 32目的IP地址
} iphead;
// ICMP数据包头结构   8字节
typedef struct ICMPHeader {
    BYTE m_byType;       // 类型
    BYTE m_byCode;       // 代码
    USHORT m_usChecksum; // 检验和
    USHORT m_usID;       // 标识符
    USHORT m_usSeq;      // 序号
    ULONG m_timestamp;   // 时间戳
} icmphead;

#define ICMP_ECHO 8         // ICMP回显请求
#define ICMP_ECHOREPLY 0    // ICMP回显应答
#define ICMP_MIN 8          // ICMP数据包最短字节数
#define DEF_PACKET_SIZE 32  // 默认数据包长度
#define MAX_PACKET 1024     // 数据包最大长度

/**
 * @brief get local ip according to IP Address Table and the best route.
 *
 * @param[out] char *local_ip							local ip
 * @param[in] const unsigned int ip_length				local ip length
 * @param[in] const PMIB_IPADDRTABLE pIPAddrTable		IP Address Table.
 * @param[in] const MIB_IPFORWARDROW bestRoute			best route connect to server.
 * @retval	  unsigned int								FALSE: get failed / TRUE: get success
 *
 * @attention: NA
 **/

//IPdotdec最好为20个字节
bool GetIpByDomainName(const char *szHost, char *IPdotdec) 
{
    if (szHost == nullptr || IPdotdec == nullptr ) {
        MSP_LOG_ERROR << "GetIpByDomainName szHost ,IPdotdec is nullptr.";
        return false;
    }
    addrinfo hints{}, *res;
    in_addr addr{};
    int err;
    memset_s(&hints,sizeof(addrinfo),0,sizeof(addrinfo));
    //memset(&hints, 0, sizeof(addrinfo));
    hints.ai_socktype = SOCK_STREAM;
    hints.ai_family = AF_INET;
    if ((err = getaddrinfo(szHost, nullptr, &hints, &res)) != 0) {
        MSP_LOG_ERROR << "getaddrinfo error " << err << " " << gai_strerror(err);
        return false;
    }
    addr.s_addr = ((sockaddr_in *) (res->ai_addr))->sin_addr.s_addr;
    freeaddrinfo(res);
    if (nullptr == inet_ntop(AF_INET, (void *) &addr, IPdotdec, 16)) {
        MSP_LOG_ERROR << "inet_ntop error "<<WSAGetLastError();
        return false;
    }
    MSP_LOG_INFO << "mdc ip address: " << IPdotdec;
    return true;
}


unsigned int GetLocalIPAccording2Route(char *local_ip,
	const unsigned int ip_length,
	 PMIB_IPADDRTABLE pIPAddrTable,
	const MIB_IPFORWARDROW bestRoute)
{
	char ipaddr[LOCAL_IP_LENGTH];
	unsigned int found = FALSE;
	DWORD loop = 0;
	char addr[LOCAL_IP_LENGTH] = { 0 };
	MIB_IPADDRROW entry = { 0 };
	struct in_addr inaddr = { 0 };

	int nm = waveOutGetNumDevs();
	MSP_LOG_INFO << "bestRoute.dwForwardIfIndex = " << bestRoute.dwForwardIfIndex;
	MSP_LOG_INFO << "bestRoute.dwForwardNextHop = " << bestRoute.dwForwardNextHop;
	MSP_LOG_INFO << "bestRoute.dwForwardMask = " << bestRoute.dwForwardMask;
	MSP_LOG_INFO << "bestRoute.dwForwardDest = " << bestRoute.dwForwardDest;
	if (pIPAddrTable->dwNumEntries < 1) {
		MSP_LOG_ERROR << "pIPAddrTable->dwNumEntries < 1";
		return 1;
	}
	for (loop = 0; loop < pIPAddrTable->dwNumEntries; ++loop)
	{
		entry = pIPAddrTable->table[loop];
		MSP_LOG_INFO << "entry.dwIndex = " << entry.dwIndex;
		MSP_LOG_INFO << "entry.dwMask = " << entry.dwMask;
		MSP_LOG_INFO << "entry.dwAddr = " << entry.dwAddr;
		MSP_LOG_INFO << "entry.dwMask = " << entry.dwMask;
		if (entry.dwIndex == bestRoute.dwForwardIfIndex)
		{
			if (entry.dwMask <= 0 || entry.dwMask >= (unsigned long)255 * 255 * 255 * 255)
			{
				//////子网掩码不存在默认此种情况下是拨号方式//////
				found = TRUE;
			}
			else
			{
				if (0 == bestRoute.dwForwardNextHop)
				{
					found = (entry.dwAddr & bestRoute.dwForwardMask) == (bestRoute.dwForwardDest & bestRoute.dwForwardMask);
				}
				else
				{
					found = (entry.dwAddr & entry.dwMask) == (bestRoute.dwForwardNextHop & entry.dwMask);
				}
			}
			if (found)
			{
				inaddr.s_addr = entry.dwAddr;
                if (nullptr == inet_ntop(AF_INET, (void *) &inaddr, ipaddr, 16)) {
                    MSP_LOG_ERROR << "inet_ntop error "<<WSAGetLastError();
                    return 1;
                }

				(void)strncpy_s(addr, LOCAL_IP_LENGTH, ipaddr, _TRUNCATE);
				MSP_LOG_INFO << "addr = " << addr;
				MSP_LOG_INFO << "ORIGINAL_INIT_IP = " << ORIGINAL_INIT_IP;
				MSP_LOG_INFO << "ORIGINAL_LOCAL_IP = " << ORIGINAL_LOCAL_IP;
				if ((0 != strcmp(addr, ORIGINAL_INIT_IP)) && (0 != strcmp(addr, ORIGINAL_LOCAL_IP)))
				{
					(void)strncpy_s(local_ip, ip_length, addr, _TRUNCATE);
					return 0;
				}
			}
		}
	}


	MSP_LOG_ERROR << "GetLocalIPAccording2Route  return first ip, mask might be incorrect";
	entry = pIPAddrTable->table[0];
	inaddr.s_addr = entry.dwAddr;

    if (nullptr == inet_ntop(AF_INET, (void *) &inaddr, ipaddr, 16)) {
        MSP_LOG_ERROR << "inet_ntop error "<<WSAGetLastError();
        return 1;
    }
	(void)strncpy_s(addr, LOCAL_IP_LENGTH, ipaddr, _TRUNCATE);
	if ((0 != strcmp(addr, ORIGINAL_INIT_IP)) && (0 != strcmp(addr, ORIGINAL_LOCAL_IP)))
	{
		(void)strncpy_s(local_ip, ip_length, addr, _TRUNCATE);
		return 0;
	}
	MSP_LOG_ERROR << "GetLocalIPAccording2Route NOT FOUND IP";
	return 1;
}


/**
 * @brief get local ip according to server address.
 *
 * @param[in] const char *server_address		server address
 * @param[in] char *local_ip					local ip able to connect to the server
 * @param[in] const unsigned int ip_length		local ip length
 * @retval	  int								FALSE: get failed / TRUE: get success
 *
 * @attention: NA
 **/
int GetLocalIPAddr(const char *server_address, char *local_ip, char *mdc_ip, const unsigned int ip_length)
{
	char *ipaddr = nullptr;
	unsigned int ret = 1;
	DWORD dwSize = 0;
	DWORD dwRetVal = 0;
	MIB_IPFORWARDROW bestRoute = { 0 };
	MIB_IPADDRTABLE buf = { 0 };
	PMIB_IPADDRTABLE pIPAddrTable = { 0 };

    MSP_LOG_INFO << "[" << __FUNCTION__ << "] entry.";
    if (!GetIpByDomainName(server_address, mdc_ip)) {
        MSP_LOG_ERROR << "Get no match ip";
        return ret;
    }
    DWORD destAddr;
    if (1 != inet_pton(AF_INET, mdc_ip, &destAddr)) {
        MSP_LOG_ERROR << "inet_pton  error" << WSAGetLastError();
        return ret;
    }
    MSP_LOG_INFO << "server_address = " << server_address;
    MSP_LOG_INFO << "mdc_ip = " << mdc_ip;
	MSP_LOG_INFO << "destAddr = " << destAddr;

	// Make an initial call to GetIpAddrTable to get the
	if (NO_ERROR != GetBestRoute((DWORD)destAddr, 0, &bestRoute))
	{
		MSP_LOG_ERROR << "GetBestRoute return error";
		return ret;
	}

	pIPAddrTable = (MIB_IPADDRTABLE*)&buf;
	if (!pIPAddrTable)
	{
		return ret;
	}

	// Make an initial call to GetIpAddrTable to get the
	// necessary size into the dwSize variable
	if (ERROR_INSUFFICIENT_BUFFER == GetIpAddrTable(pIPAddrTable, &dwSize, 0))
	{
		if (!pIPAddrTable)
		{
			MSP_LOG_ERROR << "GetIpAddrTable1 return error";
			return ret;
		}
	}

	pIPAddrTable = (MIB_IPADDRTABLE*)malloc(dwSize);
    //memset(pIPAddrTable, 0, dwSize);
    memset_s(pIPAddrTable, dwSize, 0, dwSize);
	// Make a second call to GetIpAddrTable to get the
	// actual data we want
	if (NO_ERROR != (dwRetVal = GetIpAddrTable(pIPAddrTable, &dwSize, 0)))
	{
		MSP_LOG_ERROR << "GetIpAddrTable2 return error";
		free(pIPAddrTable);
		return ret;
	}

	ret = GetLocalIPAccording2Route(local_ip, ip_length, pIPAddrTable, bestRoute);

	if (pIPAddrTable)
	{
		free(pIPAddrTable);
		pIPAddrTable = nullptr;
	}

	return ret;
}


bool getHostsIpByDns(const char* Dns,std::string &Ip)
{
    if (Dns == nullptr) {
        MSP_LOG_ERROR << "getHostsIpByDns Dns is nullptr.";
        return false;
    }
    char systemFilePath[directoryLength] = {0};
    if (0 == GetSystemDirectoryA(systemFilePath,directoryLength)) {
        MSP_LOG_ERROR << "getHostsIpByDns failed :" << GetLastError();
        return false;
    }
    MSP_LOG_INFO << "GetSystemDirectoryA path :" << systemFilePath;
    std::string hostFile = systemFilePath;
    hostFile = hostFile + "\\drivers\\etc\\hosts";
    FILE* pFile = nullptr;
    errno_t iErrCode;

    iErrCode = fopen_s(&pFile, hostFile.c_str(), "r");
    if ((0 != iErrCode) && (nullptr == pFile))
    {
        MSP_LOG_ERROR << "GetSystemDirectoryA fopen :" << hostFile << "failed";
        return false;
    }
    MSP_LOG_INFO << "GetSystemDirectoryA fopen :" << hostFile;

    char tmp[lineMaxLen] = {0};
    while (fgets(tmp,lineMaxLen,pFile)!=nullptr) {
        std::string buf = tmp;
        size_t pos = buf.find(Dns);
        if (std::string::npos != pos) {
            Ip =  buf.substr(0,pos - 1);
            fclose(pFile);
            return true;
        }
    }
    fclose(pFile);
    return false;
}

void *MyThreadProc(void *lpParameter)
{
    wireParamT *tmp = (wireParamT *)lpParameter;
    CWireShark wireShark(*tmp);
    wireShark.Init();
    wireShark.runWireShark();
    return NULL;
}

int pad_icmp(char *icmp_data, int pack_size)
{
    icmphead *icmp_header;
    char *data;

    icmp_header = (icmphead *)icmp_data; // 强制转换，填充
    icmp_header->m_byType = ICMP_ECHO;
    icmp_header->m_byCode = 0;
    icmp_header->m_usID = (USHORT)GetCurrentProcessId();
    icmp_header->m_usChecksum = 0;
    icmp_header->m_usSeq = 0;

    data = icmp_data + sizeof(icmphead); // 地址后移
    memset(data, 7, pack_size - sizeof(icmphead));
    return 1;
}

USHORT checksum(USHORT *buffer, int size)
{
    unsigned long cksum = 0;

    while (size > 1) {
        cksum += *buffer++;
        size -= sizeof(USHORT);
    }
    if (size) {
        cksum += *(UCHAR *)buffer;
    }
    cksum = (cksum >> 16) + (cksum & 0xffff);
    cksum += (cksum >> 16);
    return (USHORT)(~cksum);
}

int wireshark_pthread_create(char* IPdotdec)
{
    if (IPdotdec == nullptr) {
        MSP_LOG_ERROR << "wireshark_pthread_create IPdotdec is nullptr.";
        return 1;
    }
    char name[128];
    // 获取主机名
    if (-1 == gethostname(name, sizeof(name))) {
        MSP_LOG_ERROR << "gethostname error:" << WSAGetLastError();
        return 1;
    }
    MSP_LOG_INFO << "gethostbyname :"<< name ;

    struct hostent *pHostent = nullptr;
    // 通过主机名 获取 Windows 套接字分配的结构
    if ( nullptr == (pHostent = gethostbyname(name))) {
        MSP_LOG_ERROR << "gethostbyname error:"<< name << "\t" << WSAGetLastError();
        return 1;
    }
    if (pHostent->h_addrtype == AF_INET) {
        char** ptr = pHostent->h_addr_list;
        for (; *ptr != NULL; ptr++) {
            wireParamT tmp;
            tmp.destSrc = IPdotdec;
            tmp.addr.sin_family = AF_INET;
            tmp.addr.sin_addr = *(in_addr*)*ptr; // IP
            char str[MAX_PATH];
            if (nullptr == inet_ntop(pHostent->h_addrtype, *ptr, str, sizeof(str))) {
                continue;
            }
            MSP_LOG_INFO << "[" << __FUNCTION__ << "] start recv pingData thread, LocalAddress.ip=" << str;
            std::thread playThread(MyThreadProc, &tmp);
            playThread.detach();
            Sleep(10);
        }
    }
	return 0;
}

int wireshark_pthread_createWin(char* IPdotdec)
{
    if (IPdotdec == nullptr) {
        MSP_LOG_ERROR << "wireshark_pthread_createWin IPdotdec is nullptr.";
        return 1;
    }
    unsigned long family = AF_INET;
    unsigned long flags = GAA_FLAG_SKIP_ANYCAST| GAA_FLAG_SKIP_MULTICAST| GAA_FLAG_SKIP_DNS_SERVER;
    PIP_ADAPTER_ADDRESSES pAddresses = NULL;
    PIP_ADAPTER_ADDRESSES pCurrAddresses = NULL;
    PIP_ADAPTER_UNICAST_ADDRESS pUnicast = NULL;
    unsigned long outBufLen = 0;
    outBufLen = sizeof(IP_ADAPTER_ADDRESSES);
	pAddresses = (IP_ADAPTER_ADDRESSES *)calloc(1,outBufLen);
	
    //ERROR_BUFFER_OVERFLOW SizePointer 参数指示的缓冲区大小太小，无法保存适配器信息或 AdapterAddresses 参数为 NULL
    if (GetAdaptersAddresses(family, flags, NULL, pAddresses, &outBufLen) == ERROR_BUFFER_OVERFLOW) {
		free(pAddresses);
		pAddresses = (IP_ADAPTER_ADDRESSES *)calloc(1, outBufLen);
	}
    if (pAddresses == NULL) {
		MSP_LOG_ERROR << "Memory allocation failed for IP_ADAPTER_ADDRESSES struct.";
        return 1;
	}
    if (GetAdaptersAddresses(family, flags, NULL, pAddresses, &outBufLen) != ERROR_SUCCESS ) {
        MSP_LOG_ERROR << "gethostname error:" << WSAGetLastError();
        return 1;
	}

    pCurrAddresses = pAddresses;
    while (pCurrAddresses) {
        if (IfOperStatusUp != pCurrAddresses->OperStatus) {
            pCurrAddresses = pCurrAddresses->Next;
            continue;
        }
        pUnicast = pCurrAddresses->FirstUnicastAddress;
        if (pUnicast != NULL) {
            for (int i = 0; pUnicast != NULL; i++) {
                wireParamT tmp;
                tmp.destSrc = IPdotdec;
                tmp.addr.sin_family = AF_INET;
                tmp.addr.sin_addr = ((sockaddr_in*)&(pUnicast->Address.lpSockaddr->sa_family))->sin_addr; // IP

                MSP_LOG_INFO << "[" << __FUNCTION__ << "] start recv pingData thread, UnicastAddress.ip=" << inet_ntoa(((sockaddr_in*)&(pUnicast->Address.lpSockaddr->sa_family))->sin_addr);
                std::thread playThread(MyThreadProc,&tmp);
                playThread.detach();
                Sleep(10);
                pUnicast = pUnicast->Next;
            }
        }
        pCurrAddresses = pCurrAddresses->Next;
    }
    free(pAddresses);
    pAddresses == NULL;
	return 0;
}


int ping_icpm_send(char* IPdotdec, char *local_ip, const unsigned int ip_length)
{
    if (IPdotdec == nullptr || local_ip == nullptr) {
        MSP_LOG_ERROR << "ping_icpm_send IPdotdec, local_ip is nullptr.";
        return 1;
    }

    int Time_out, pack_size;
    int send_icmp;
    SOCKET sockPing;                   // 定义套接字
    int timeout = 1000;                // 定义超时时间1s
    unsigned int dst_addr;             // 若不是域名，接收ip
    struct sockaddr_in dst_ip; 		   // 定义源ip和目的ip
    char *icmp_data = NULL;                   // ICMP数据包指针
    unsigned short seq_init = 0;       // 定义初始序列号
    int ret = 0;
    int sendCount = 0;

    sockPing = socket(AF_INET, SOCK_RAW, IPPROTO_ICMP); // 创建套接字
    if (sockPing == INVALID_SOCKET) {                   // 套接字创建失败
        MSP_LOG_ERROR << "套接字创建失败";
        boost::mutex::scoped_lock guard(CWireShark::mutexResult);
        CWireShark::result = true;
        return 1;
    }

    Time_out = setsockopt(sockPing, SOL_SOCKET, SO_SNDTIMEO, (const char *)&timeout, sizeof(timeout));
    if (Time_out == SOCKET_ERROR) { // 设置发送超时时间
        MSP_LOG_ERROR << "设置发送超时时间失败";
        closesocket(sockPing);
        boost::mutex::scoped_lock guard(CWireShark::mutexResult);
        CWireShark::result = true;
        return 1;
    }

    Time_out = setsockopt(sockPing, SOL_SOCKET, SO_RCVTIMEO, (const char *)&timeout, sizeof(timeout));
    if (Time_out == SOCKET_ERROR) { // 设置接收超时时间
        MSP_LOG_ERROR << "设置接收超时时间失败";
        closesocket(sockPing);
        boost::mutex::scoped_lock guard(CWireShark::mutexResult);
        CWireShark::result = true;
        return 1;
    }

	dst_addr = inet_addr(IPdotdec); // 直接由ip获取地址
	if (dst_addr == INADDR_NONE) {
		MSP_LOG_ERROR << "不合法的网络地址";
        closesocket(sockPing);
        boost::mutex::scoped_lock guard(CWireShark::mutexResult);
        CWireShark::result = true;
        return 1;
	}

	dst_ip.sin_addr.s_addr = dst_addr;
	dst_ip.sin_family = AF_INET;

    pack_size = DEF_PACKET_SIZE;
    pack_size += sizeof(ICMPHeader); // 确定IP数据包数据字段大小（即ICMP包大小）

    icmp_data = (char *)malloc(MAX_PACKET); // 申请地址

    if (!icmp_data ) {
        MSP_LOG_ERROR << "地址块申请失败";
        closesocket(sockPing);
        boost::mutex::scoped_lock guard(CWireShark::mutexResult);
        CWireShark::result = true;
        return 1;
    }

    memset(icmp_data, 1, MAX_PACKET); // 填充ICMP头

    pad_icmp(icmp_data, pack_size); // 填充ICMP数据
    MSP_LOG_INFO << "start send ping data:" << inet_ntoa(dst_ip.sin_addr);

    ((icmphead *)icmp_data)->m_usChecksum = 0;
    ((icmphead *)icmp_data)->m_timestamp = GetTickCount();
    ((icmphead *)icmp_data)->m_usSeq = seq_init++;
    ((icmphead *)icmp_data)->m_usChecksum = checksum((USHORT *)icmp_data, pack_size);

    // 发送数据包
    send_icmp = sendto(sockPing, icmp_data, pack_size, 0, (struct sockaddr *)&dst_ip, sizeof(dst_ip));
    while(true){
        if (CWireShark::dstAddr == IPdotdec) {
            break;
        }
        Sleep(10);
        sendCount++;
        if (sendCount > 200){
            boost::mutex::scoped_lock guard(CWireShark::mutexResult);
            CWireShark::result = true;
            ret = 1;
            MSP_LOG_WARNING << "获取本地发出ping 包 超时." ;
            break;
        }
        boost::mutex::scoped_lock guard(CWireShark::mutexResult);
        if (CWireShark::result) {
            break;
        }
    }
    MSP_LOG_INFO << "stop send ping data:" << inet_ntoa(dst_ip.sin_addr);
    {
        boost::mutex::scoped_lock guard(CWireShark::mutexSrcAddr);
        MSP_LOG_DEBUG << "ping :\"" << IPdotdec << "\" from ip:\t\t\t" << CWireShark::srcAddr.c_str();
        if (CWireShark::srcAddr != "") {
            (void)strncpy_s(local_ip, ip_length, CWireShark::srcAddr.c_str(), _TRUNCATE);
        }
    }
    
    free(icmp_data);
	icmp_data = NULL;
    closesocket(sockPing);
    return ret;
}

/**
 * @brief get local ip according to server address by ping.
 *
 * @param[in] const char *server_address		server address
 * @param[in] char *local_ip					local ip able to connect to the server
 * @param[in] const unsigned int ip_length		local ip length
 * @retval	  int								FALSE: get failed / TRUE: get success
 *
 * @attention: NA
 **/
int GetLocalIPAddrEx(const char *server_address, char *local_ip, char *mdc_ip, const unsigned int ip_length)
{
    MSP_LOG_INFO << "[" << __FUNCTION__ << "] entry.";
    if (server_address == nullptr || local_ip == nullptr || mdc_ip == nullptr) {
        MSP_LOG_ERROR << "GetLocalIPAddrEx server_address ,local_ip , mdc_ip is null." ;
        return 1;
    }
    int ret = 0;
    WSADATA wd;
    ret = WSAStartup(MAKEWORD(2, 2), &wd);
    CWireShark::srcAddr = "";
    CWireShark::result = false;
    if (ret) {
        MSP_LOG_ERROR << "WSAStartup函数错误" ;
        return 1;
    }
	
    std::string  Ip = "";
    MSP_LOG_INFO << "Enter GetLocalIPAddrEx:"<<server_address;
    // 通过解析 域名 获取到 mdcip 地址
    if (!GetIpByDomainName(server_address, mdc_ip)) {
        if (!getHostsIpByDns(server_address,Ip)) {
            MSP_LOG_ERROR << "getHostsIpByDns Get no match ip";
            WSACleanup();
            return 1;
        } else {
            strncpy_s(mdc_ip, LOCAL_IP_LENGTH,Ip.c_str(),_TRUNCATE);
        }
    }
    MSP_LOG_INFO << "GetIpByDomainNameEx IPdotdec: "<<mdc_ip;
    // 通过 windows api 获取 本地ip地址 列表 启动 原始套接字 抓icmp 包 获取本地 ip
    wireshark_pthread_create(mdc_ip);
    // 通过 获取本地计算机  网络适配器 启动 原始套接字 抓icmp 包 获取本地 ip
    wireshark_pthread_createWin(mdc_ip);
    // 向  mdc 发送 icmp 包
    ret = ping_icpm_send(mdc_ip,local_ip,ip_length);
    WSACleanup();
    CWireShark::dstAddr = mdc_ip;
    if (0 == strlen(local_ip))
        ret = -1;
    return ret;
}

