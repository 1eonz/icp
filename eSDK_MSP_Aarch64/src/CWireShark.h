#ifndef CWIRESHARK_H_
#define CWIRESHARK_H_
#include <iostream>
#include <stdio.h>
#include <stdlib.h>
#include <sys/types.h>
#include <sys/socket.h>
#include <sys/ioctl.h>
#include <netinet/in.h>
#include <netinet/ether.h>
#include <unistd.h>
#include <fcntl.h>
#include <arpa/inet.h>
#include <string.h>
#include <ifaddrs.h>
#include <net/if.h>
#include <map>
#include <linux/if_packet.h>
#include <boost/thread/mutex.hpp>
#include <boost/thread/locks.hpp>


//#pragma comment(lib, "Ws2_32.lib")

using namespace std;

// IP首部
typedef struct tIPPackHead {
    unsigned char ver_hlen;   // IP协议版本和IP首部长度。高4位为版本，低4位为首部的长度(单位为4bytes)
	unsigned char byTOS;      // 服务类型
    unsigned short wPacketLen; // IP包总长度。包括首部，单位为byte。[Big endian]
	unsigned short wSequence;  // 标识，一般每个IP包的序号递增。[Big endian]

    union {
		unsigned short Flags;  // 标志
		unsigned short FragOf; // 分段偏移
    };
	unsigned char byTTL;          // 生存时间
	unsigned char byProtocolType; // 协议类型，见PROTOCOL_TYPE定义
	unsigned short wHeadCheckSum;  // IP首部校验和[Big endian]
    unsigned long dwIPSrc;       // 源地址
	unsigned long dwIPDes;       // 目的地址
	unsigned char Options;        // 选项
} IP_HEAD;

typedef struct {
    string destSrc;
    sockaddr_in addr;
} wireParamT;

typedef std::map<std::string,std::string> networkCardInfoMap;

class CWireShark {
public:
    CWireShark() {};
    CWireShark(wireParamT tmp);
    int Init();

    int runWireShark();

    int DecodeIP(char *buf, int len);

    static void AutoWSACleanup();

    void closeSocket(int sock);

    void getNetworkCardInfo();

    std::string getNetworkCardName(std::string);

    static bool result;
    static std::string srcAddr;
    static boost::mutex mutexResult;
    static boost::mutex mutexSrcAddr;

private:
    wireParamT wireParam;
    int cnt;
    int sock;
    networkCardInfoMap _networkCardInfoMap;
};


#endif
