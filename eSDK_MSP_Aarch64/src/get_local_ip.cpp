#include <stdio.h>
//#include <WinSock2.h>
//#include <WS2tcpip.h>
//#include <iphlpapi.h>
#include <malloc.h>
#include <stdlib.h>
#include <string.h>
//#include <mmsystem.h>
#include "common/msp_common_def.h"
#include "logsrv.h"
#include "securec.h"
#include <netdb.h>
#include <thread>
#include "CWireShark.h"


//#pragma comment(lib, "iphlpapi.lib")
//#pragma comment(lib, "WS2_32.lib")
//#pragma comment(lib, "Winmm.lib")//aaron_modify

static const char *ORIGINAL_INIT_IP = "0.0.0.0";
static const char *ORIGINAL_LOCAL_IP = "127.0.0.1";
#define LOCAL_IP_LENGTH (20)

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
	unsigned char m_byType;       // 类型
	unsigned char m_byCode;       // 代码
	unsigned short m_usChecksum; // 检验和
	unsigned short m_usID;       // 标识符
	unsigned short m_usSeq;      // 序号
    unsigned long m_timestamp;   // 时间戳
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
    hints.ai_family = AF_UNSPEC;
    //hints.ai_family = AF_INET;
    if ((err = getaddrinfo(szHost, nullptr, &hints, &res)) != 0) {
        MSP_LOG_ERROR << "getaddrinfo error " << err << " " << gai_strerror(err);
        return false;
    }
    addr.s_addr = ((sockaddr_in *) (res->ai_addr))->sin_addr.s_addr;
    freeaddrinfo(res);
    if (nullptr == inet_ntop(AF_INET, (void *) &addr, IPdotdec, 16)) {
        MSP_LOG_ERROR << "inet_ntop error ";
        return false;
    }
    MSP_LOG_INFO << "ip address: " << IPdotdec;
    return true;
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
    if (icmp_data == nullptr) {
        MSP_LOG_ERROR << "pad_icmp icmp_data is nullptr.";
        return 0;
    }
    icmphead *icmp_header;
    char *data;

    icmp_header = (icmphead *)icmp_data; // 强制转换，填充
    icmp_header->m_byType = ICMP_ECHO;
    icmp_header->m_byCode = 0;
    icmp_header->m_usID = (unsigned short)getpid();
    icmp_header->m_usChecksum = 0;
    icmp_header->m_usSeq = 0;

    data = icmp_data + sizeof(icmphead); // 地址后移
    memset(data, 7, pack_size - sizeof(icmphead));
    return 1;
}

unsigned short checksum(unsigned short *buffer, int size)
{
    if (buffer == nullptr) {
        MSP_LOG_ERROR << "checksum buffer is nullptr.";
        return 0;
    }
    unsigned long cksum = 0;

    while (size > 1) {
        cksum += *buffer++;
        size -= sizeof(unsigned short);
    }
    if (size) {
        cksum += *(unsigned char *)buffer;
    }
    cksum = (cksum >> 16) + (cksum & 0xffff);
    cksum += (cksum >> 16);
    return (unsigned short)(~cksum);
}

int wireshark_pthread_create(char* IPdotdec)
{
    if (IPdotdec == nullptr) {
        MSP_LOG_ERROR << "wireshark_pthread_create IPdotdec is nullptr.";
        return 1;
    }
    struct ifaddrs *ifaddrs_struct = NULL;

    if (getifaddrs(&ifaddrs_struct) != 0) {
        MSP_LOG_ERROR<<"getifaddrs error!";
        return ;
    }

    struct ifaddrs *tmp_ifaddrs = ifaddrs_struct;
    while (tmp_ifaddrs != NULL) {
        // IPv4
        if ((tmp_ifaddrs->ifa_addr->sa_family == AF_INET)&& !((tmp_ifaddrs->ifa_flags)&IFF_LOOPBACK)) {
            wireParamT tmp;
            tmp.destSrc = IPdotdec;
            tmp.addr.sin_family = AF_INET;
            tmp.addr.sin_addr = ((struct sockaddr_in *)tmp_ifaddrs->ifa_addr)->sin_addr; // IP
            
            MSP_LOG_ERROR << "gethostbyname->ip:"<< inet_ntoa(tmp.addr.sin_addr);

            std::thread playThread(MyThreadProc,&tmp);
            playThread.detach();
            usleep(5*1000);
        }

        tmp_ifaddrs = tmp_ifaddrs->ifa_next;
    }

    freeifaddrs(ifaddrs_struct);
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
    int sockPing;                   // 定义套接字
    struct timeval timeout = {10,0};                // 定义超时时间1s
    unsigned int dst_addr;             // 若不是域名，接收ip
    struct sockaddr_in dst_ip; 		   // 定义源ip和目的ip
    char *icmp_data = NULL;                   // ICMP数据包指针
    unsigned short seq_init = 0;       // 定义初始序列号
    int ret = 0;
    int sendCount = 0;

    sockPing = socket(AF_INET, SOCK_RAW, IPPROTO_ICMP); // 创建套接字
    if (sockPing == -1) {                   // 套接字创建失败
        MSP_LOG_ERROR << "套接字创建失败";
        return 1;
    }

    Time_out = setsockopt(sockPing, SOL_SOCKET, SO_SNDTIMEO, (const char *)&timeout, sizeof(timeout));
    if (Time_out == -1) { // 设置发送超时时间
        close(sockPing);
        MSP_LOG_ERROR << "设置发送超时时间失败";
        return 1;
    }

    Time_out = setsockopt(sockPing, SOL_SOCKET, SO_RCVTIMEO, (const char *)&timeout, sizeof(timeout));
    if (Time_out == -1) { // 设置接收超时时间
        close(sockPing);
        MSP_LOG_ERROR << "设置接收超时时间失败";
        return 1;
    }

	dst_addr = inet_addr(IPdotdec); // 直接由ip获取地址
	if (dst_addr == -1) {
		MSP_LOG_ERROR << "不合法的网络地址";
        close(sockPing);
        return 1;
	}

	dst_ip.sin_addr.s_addr = dst_addr;
	dst_ip.sin_family = AF_INET;

    pack_size = DEF_PACKET_SIZE;
    pack_size += sizeof(ICMPHeader); // 确定IP数据包数据字段大小（即ICMP包大小）

    icmp_data = (char *)malloc(MAX_PACKET); // 申请地址

    if (!icmp_data ) {
        MSP_LOG_ERROR << "地址块申请失败";
        close(sockPing);
        return 1;
    }

    memset(icmp_data, 1, MAX_PACKET); // 填充ICMP头

    pad_icmp(icmp_data, pack_size); // 填充ICMP数据
    MSP_LOG_DEBUG << "正在Ping :" << inet_ntoa(dst_ip.sin_addr);

    ((icmphead *)icmp_data)->m_usChecksum = 0;
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC,&ts);
    ((icmphead *)icmp_data)->m_timestamp = (ts.tv_sec*1000+ts.tv_nsec/1000000);
    ((icmphead *)icmp_data)->m_usSeq = seq_init++;
    ((icmphead *)icmp_data)->m_usChecksum = checksum((unsigned short *)icmp_data, pack_size);

    // 发送数据包
    send_icmp = sendto(sockPing, icmp_data, pack_size, 0, (struct sockaddr *)&dst_ip, sizeof(dst_ip));
    while(true){
        if (CWireShark::result) {
            break;
        }
        usleep(10*1000);
        sendCount++;
        if (sendCount > 100){
            boost::mutex::scoped_lock guard(CWireShark::mutexResult);
            CWireShark::result = false;
            ret = 1;
            MSP_LOG_DEBUG << "获取本地发出ping 包 超时." ;
            break;
        }
    }
    {
        boost::mutex::scoped_lock guard(CWireShark::mutexSrcAddr);
        MSP_LOG_DEBUG << "ping :\"" << IPdotdec << "\" from ip:\t\t\t" << CWireShark::srcAddr.c_str();
        if (CWireShark::srcAddr != "") {
            (void)strncpy_s(local_ip, ip_length, CWireShark::srcAddr.c_str(), ip_length -1);
        }
    }
    
    free(icmp_data);
	icmp_data = NULL;
    shutdown(sockPing,SHUT_RDWR);
    close(sockPing);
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
int GetLocalIPAddrEx(const char *server_address, char *local_ip, const unsigned int ip_length)
{
    if (server_address == nullptr || local_ip == nullptr ) {
        MSP_LOG_ERROR << "GetLocalIPAddrEx server_address ,local_ip is null." ;
        return 1;
    }
	unsigned int ret = 1;
	char IPdotdec[LOCAL_IP_LENGTH];
 
    if (!GetIpByDomainName(server_address, IPdotdec)) {
        MSP_LOG_ERROR << "Get no match ip";
        return 1;
    }

	if (wireshark_pthread_create(IPdotdec) != 0) {
		MSP_LOG_ERROR << "wireshark_pthread_create failed";
		return 1;
	}
    
    return ping_icpm_send(IPdotdec,local_ip,ip_length);
}
