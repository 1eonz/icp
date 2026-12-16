#ifndef CWIRESHARK_H_
#define CWIRESHARK_H_
#include <iostream>
#include <winsock2.h>
#include <windows.h>
#include <string.h>
#include <mstcpip.h>
#include <thread>
#include <boost/thread/mutex.hpp>
#include <boost/thread/locks.hpp>
#pragma comment(lib, "WS2_32.lib")

// IP首部
typedef struct tIPPackHead {
    BYTE ver_hlen;   // IP协议版本和IP首部长度。高4位为版本，低4位为首部的长度(单位为4bytes)
    BYTE byTOS;      // 服务类型
    WORD wPacketLen; // IP包总长度。包括首部，单位为byte。[Big endian]
    WORD wSequence;  // 标识，一般每个IP包的序号递增。[Big endian]

    union {
        WORD Flags;  // 标志
        WORD FragOf; // 分段偏移
    };
    BYTE byTTL;          // 生存时间
    BYTE byProtocolType; // 协议类型，见PROTOCOL_TYPE定义
    WORD wHeadCheckSum;  // IP首部校验和[Big endian]
    DWORD dwIPSrc;       // 源地址
    DWORD dwIPDes;       // 目的地址
    BYTE Options;        // 选项
} IP_HEAD;

typedef struct {
    std::string destSrc;
    sockaddr_in addr;
} wireParamT;

// 通过原始套接字 抓取icmp 包 获取 本地 ip
class CWireShark {
public:
    CWireShark() {};
    CWireShark(wireParamT tmp);
    int Init();

    int runWireShark();

    int DecodeIP(char *buf, int len);

    static void AutoWSACleanup();

    void closeSocket(SOCKET sock);
 
    static bool result;
    static std::string srcAddr;
    static std::string dstAddr;
    static boost::mutex mutexResult;
    static boost::mutex mutexSrcAddr;
private:
    wireParamT wireParam;
    int cnt;
    SOCKET sock;
};


#endif