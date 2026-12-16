#include "CWireShark.h"
#include "logsrv.h"

bool CWireShark::result = false;
std::string CWireShark::srcAddr = "";
std::string CWireShark::dstAddr = "";
boost::mutex CWireShark::mutexResult;
boost::mutex CWireShark::mutexSrcAddr;

CWireShark::CWireShark(wireParamT tmp)
{
    wireParam.destSrc = tmp.destSrc;
    wireParam.addr.sin_addr = tmp.addr.sin_addr;
    wireParam.addr.sin_family = tmp.addr.sin_family;
    wireParam.addr.sin_port = 0;
}

int CWireShark::Init()
{
    sock = socket(AF_INET, SOCK_RAW, IPPROTO_IP);
    if (sock == INVALID_SOCKET) {
        MSP_LOG_ERROR << WSAGetLastError();
        return 0;
    }

    if (::bind(sock, (sockaddr *)&(wireParam.addr), sizeof(wireParam.addr)) == SOCKET_ERROR) {
        closesocket(sock);
        MSP_LOG_ERROR << WSAGetLastError();
        return 0;
    }

    // 设置该SOCKET为接收所有流经绑定的IP的网卡的所有数据，包括接收和发送的数据包
    u_long sioarg = 1;
    DWORD wt = 0;
    if (WSAIoctl(sock, SIO_RCVALL, &sioarg, sizeof(sioarg), NULL, 0, &wt, NULL, NULL) == SOCKET_ERROR) {
        closesocket(sock);
        MSP_LOG_ERROR << WSAGetLastError();
        return 0;
    }

    // 我们只需要接收数据，因此设置为阻塞IO，使用最简单的IO模型
    u_long bioarg = 0;
    if (ioctlsocket(sock, FIONBIO, &bioarg) == SOCKET_ERROR) {
        closesocket(sock);
        MSP_LOG_ERROR << WSAGetLastError();
        return 0;
    }
    MSP_LOG_INFO << "CWireShark::Init successfully";
    return 0;
}

int CWireShark::DecodeIP(char *buf, int len)
{
    if (buf == nullptr) {
        MSP_LOG_INFO << "DecodeIP buf is nullptr.";
        return 1;
    }
    int n = len;
    if (n >= sizeof(IP_HEAD)) {
        IP_HEAD iphead;
        iphead = *(IP_HEAD *)buf;
        std::string dst = inet_ntoa(*(in_addr *)&iphead.dwIPDes);
        std::string src = inet_ntoa(*(in_addr *)&iphead.dwIPSrc);
        if ((int(iphead.byProtocolType) == 1) && (wireParam.destSrc.compare(dst) == 0)) {
            {
                boost::mutex::scoped_lock guard(mutexSrcAddr);
                srcAddr = inet_ntoa(*(in_addr *)&iphead.dwIPSrc);
                MSP_LOG_INFO << "[" << __FUNCTION__ << "] dst.ip=" << dst << ", (get localIP)src.ip=" << src << " ;  iphead.byProtocolType="
                    << (int)(iphead.byProtocolType) << " -- " << iphead.byProtocolType << ", wireParam.destSrc=" << wireParam.destSrc;
            }
            {
                boost::mutex::scoped_lock guard(mutexResult);
                result = true;
            } 
        }
    }
    return 0;
}

void CWireShark::closeSocket(SOCKET sock)
{
    closesocket(sock);
}

int CWireShark::runWireShark()
{
    char buf[65535];
    int len = 0;
    do {
        len = recv(sock, buf, sizeof(buf), 0);
        if (len > 0) {
            DecodeIP(buf, len);
        }
		Sleep(50);
    } while (!result);
    closesocket(sock);
    return 0;
}