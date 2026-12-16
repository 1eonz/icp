#include "CWireShark.h"
#include "logsrv.h"
#include <errno.h>

bool CWireShark::result = false;
string CWireShark::srcAddr = "";
boost::mutex CWireShark::mutexResult;
boost::mutex CWireShark::mutexSrcAddr;
const int INET_ADDR_STR_LEN = 256;

CWireShark::CWireShark(wireParamT tmp)
{
    wireParam.destSrc = tmp.destSrc;
    wireParam.addr.sin_addr = tmp.addr.sin_addr;
    wireParam.addr.sin_family = tmp.addr.sin_family;
    wireParam.addr.sin_port = 0;
}

void CWireShark::getNetworkCardInfo()
{
    struct ifaddrs *ifaddrs_struct = NULL;
    void *addrptr = NULL;
    
    // 获取本地 网络接口信息
    if (getifaddrs(&ifaddrs_struct) != 0) {
        MSP_LOG_ERROR<<"getifaddrs error!";
        return ;
    }

    struct ifaddrs *tmp_ifaddrs = ifaddrs_struct;
    while (tmp_ifaddrs != NULL) {
        // IPv4
        if ((tmp_ifaddrs->ifa_addr->sa_family == AF_INET)&& !((tmp_ifaddrs->ifa_flags)&IFF_LOOPBACK)) {
            char addr_buf[INET_ADDR_STR_LEN];
            addrptr = &((struct sockaddr_in *)tmp_ifaddrs->ifa_addr)->sin_addr;
            if (inet_ntop(AF_INET, addrptr, addr_buf, INET_ADDR_STR_LEN) == NULL) {
                MSP_LOG_ERROR<<"inet_ntop error!\n";
                freeifaddrs(ifaddrs_struct);
                return ;
            }
            
            _networkCardInfoMap.insert(make_pair(std::string(addr_buf),std::string(tmp_ifaddrs->ifa_name)));
            MSP_LOG_INFO << "insert ip name :"<<tmp_ifaddrs->ifa_name<< "\t ip:" << addr_buf;
        }

        tmp_ifaddrs = tmp_ifaddrs->ifa_next;
    }

    freeifaddrs(ifaddrs_struct);
}

int CWireShark::Init()
{
    sock = socket(PF_PACKET, SOCK_RAW, htons(ETH_P_ALL));
    if (sock == -1) {
	    MSP_LOG_ERROR<<"CWireShark socket error";
        return 0;
    }

    getNetworkCardInfo();

    struct sockaddr_ll sll;
    memset(&sll, 0 , sizeof(sll));

    sll.sll_family = PF_PACKET;
    struct ifreq ifstruct;
    std::string netName = getNetworkCardName(inet_ntoa(wireParam.addr.sin_addr));
    
    if ("" != netName) {
        strcpy(ifstruct.ifr_name,netName.c_str());
        MSP_LOG_INFO<<"CWireShark ::destSrc:"<<wireParam.destSrc.c_str()<<"\tip:"<<inet_ntoa(wireParam.addr.sin_addr)<<"name:\t"<<netName;
    }
    ioctl(sock, SIOCGIFINDEX, &ifstruct);
    sll.sll_ifindex = ifstruct.ifr_ifindex;
    sll.sll_protocol = htons(ETH_P_ALL);

    if (-1 == bind(sock, (struct sockaddr *)(&sll), sizeof(sll))) {
        MSP_LOG_ERROR<<"errno:"<<errno;
        perror("bind error:");
        close(sock);
        return 0;
    }
    MSP_LOG_INFO<<"CWireShark init success";
    return 0;
}

int CWireShark::DecodeIP(char *buf, int len)
{
    int n = len;
#if 1
    char src[16]={0};
    char dst[16]={0};
    snprintf(src,sizeof(src),"%d.%d.%d.%d",buf[26]&0xff,buf[27]&0xff,buf[28]&0xff,buf[29]&0xff);
    snprintf(dst,sizeof(dst),"%d.%d.%d.%d",buf[30]&0xff,buf[31]&0xff,buf[32]&0xff,buf[33]&0xff);
    string tmpsrc = src;
    string tmpdst = dst;
    string mysrc = inet_ntoa(wireParam.addr.sin_addr);
    if ((1 == buf[23]&0xff) && (wireParam.destSrc.compare(tmpdst) == 0) && (mysrc.compare(tmpsrc)== 0)){
        MSP_LOG_INFO<<"src:"<<tmpsrc<<"\t"<<"dst:"<<tmpdst<<"\tmyself:"<<pthread_self()<<"\tbuflen:"<<len<<endl;
        srcAddr = tmpsrc;
        result = true;
    }
#endif
    return 0;
}

void CWireShark::AutoWSACleanup()
{
}

void CWireShark::closeSocket(int sock)
{
    shutdown(sock,SHUT_RDWR); 
    close(sock);
}

int CWireShark::runWireShark()
{
    char buf[65535];
    int len = 0;
    do {
        len = recv(sock, buf, sizeof(buf), 0);
        if (len > 0) {
            DecodeIP(buf, len);
            memset(buf,0,sizeof(buf));
        }
        usleep(10*1000);
    } while (!result);
    shutdown(sock,SHUT_RDWR);
    close(sock);
    return 0;
}

std::string CWireShark::getNetworkCardName(std::string ip)
{
    MSP_LOG_INFO << "getNetworkCardName ip:"<< ip;
    map<std::string,std::string>::iterator it = _networkCardInfoMap.find(ip);
    if (it != _networkCardInfoMap.end()){
        return it->second;
    }
    return "";
}
