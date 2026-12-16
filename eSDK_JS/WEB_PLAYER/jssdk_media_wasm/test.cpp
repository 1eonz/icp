//#include <emscripten.h>
//#include <stdio.h>
//#include <stdlib.h>
//#include <string.h>
//
//// 确保函数被导出到 WebAssembly 中
//extern "C" {
//
//	EMSCRIPTEN_KEEPALIVE int func_square(int x) {
//		return x * x;
//	}
//
//	EMSCRIPTEN_KEEPALIVE int func_sum(int x, int y) {
//		return x + y;
//	}
//
//} // extern "C"
#include <cstdint>
#include <winsock2.h>
#include <memory>
#include <thread>
#include <list>
#include <ctime>
#include <chrono>
#include <sstream>
#include <iomanip>
#include <mutex>
#include <deque>
#include <iostream>
#include <random> 
#include <d3d9.h>
#include <windows.h>
#include <dxgi.h>
#include <map>
#include "rtpparse.h"
#include <fstream>
#include <stdio.h>
using namespace std;
extern "C" void PushVideoRTPPacket(int cid, char* data, int length);
extern "C" void StopRTPParse(int cid);
extern "C" void ReadPacket(int cid);
extern "C" int GetFirstRTPPacket(int ssrc, char *rtppkt);
extern "C" int PushAudioRTPPacket(uint8_t* buffer, size_t length, int cid);
extern "C" int amr_to_rtp(const uint8_t* amr_data, int amr_size, uint8_t* rtp_packet, int32_t ssrc);
extern std::mutex g_mutex;
extern std::condition_variable cv;
typedef void(*AudioDecoderCallback)(unsigned char* data_y, int size, int pts);
typedef void(*EncoderCallback)(unsigned char* data_y, int cid);
extern "C" void init_decoder(AudioDecoderCallback video_callback, AudioDecoderCallback audio_callback);

SOCKET RecvSocket;
char RecvBuf[4096];
int BufLen = 4096;
sockaddr_in RecvAddr;
sockaddr_in SenderAddr;
SOCKET sock_Client;
SOCKADDR_IN addr_server;
int SenderAddrSize = sizeof(SenderAddr);
 bool flag = true;
 FILE* savefd_YUV = NULL;
 FILE* savefd_amr = NULL;
 void OnYUVcallback(unsigned char* data_y, int size, int pts)
 {
	 printf("############recv payload size %d \n", size);
	 if (NULL == savefd_YUV) {
		 savefd_YUV = fopen("123.yuv", "wb");
	 }
	 else if ( NULL != savefd_YUV)
	 {
		 fwrite(data_y, 1, size, savefd_YUV);
		 fflush(savefd_YUV);
	 }
 }

 void OnAudiocallback(unsigned char* data_y, int size, int pts)
 {
	 if (NULL == savefd_amr) {
		 savefd_amr = fopen("output.amr", "wb");
		 const char* amrHeader = "#!AMR\n";
		 fwrite(amrHeader, 1, strlen(amrHeader), savefd_amr);
	 }

	 if (NULL != savefd_amr)
	 {
		 fwrite(data_y, 1, size, savefd_amr);
		 fflush(savefd_amr);

		 //收到的 amr数据 测试打包arm为rtp包发送
		auto rtp_packet = new uint8_t[12 + size];
		amr_to_rtp((uint8_t*)data_y, size, rtp_packet, 123123);
		sendto(sock_Client, (char*)rtp_packet, size +12, 0, (SOCKADDR*)&addr_server, sizeof(SOCKADDR));
		delete[] rtp_packet;
	 }
 }
struct buffer_data {
	char buf[4096];
	int size; ///< size left in the buffer
};
void printBinary(uint8_t* data, int len)
{
	char buf[500000] = { 0 };
	char tmp[5] = { 0 };
	int i = 0;

	for (i = 0; i < len; i++)
	{
		snprintf(tmp, 5, " %02x", data[i]);
		strcat(buf, tmp);
	}
	printf("key 16:%s, len:%d\n", buf, len);

	return;
}

void MyRTPCallback(char* data, int length)
{
	sendto(sock_Client, data, length, 0, (SOCKADDR*)&addr_server, sizeof(SOCKADDR));
	//printBinary((uint8_t*)data, length);
}
extern RTPCallback callback;
int exitflag = 0;


void writeAMRHeader(std::ofstream& outputFile, bool isWideband)
{
	const char* amrHeader = isWideband ? "#!AMR-WB\n" : "#!AMR\n";
	outputFile.write(amrHeader, strlen(amrHeader));
	if (!outputFile)
	{
		std::cerr << "Error writing AMR header to file." << std::endl;
	}
}
void read_thread()
{
	int packetCount = 0;
	init_decoder(OnYUVcallback, OnAudiocallback);

	while (flag)
	{
		//printf("start recv packet\n");
		int iResult = recvfrom(RecvSocket,
			RecvBuf, BufLen, 0, (SOCKADDR *)& SenderAddr, &SenderAddrSize);
		if (iResult == SOCKET_ERROR && packetCount == 0) {
			printf("recvfrom SOCKET_ERROR\n");
			continue;
		}
		else if (iResult == SOCKET_ERROR)
		{
			wprintf(L"recvfrom failed with error %d\n", WSAGetLastError());
			break;
		}

		PushVideoRTPPacket(1,(char*)RecvBuf, iResult);//可以是音频 可以是视频  接口内部区分
		printf("recv rtp len %d\n", iResult);
		packetCount++;
	}
	StopRTPParse(1);
	printf("read_thread leave\n");
	flag = false;
	exitflag = 1;
}

void rtp_thread()
{
	printf("rtp_thread enter\n");
	while (exitflag == 0)
	{
		ReadPacket(1);
	}
	printf("rtp_thread leave\n");
}
int main()
{
	WSADATA wsaData;
	int iResult = WSAStartup(MAKEWORD(2, 2), &wsaData);
	if (iResult != NO_ERROR) {
		wprintf(L"WSAStartup failed with error %d\n", iResult);
		return -1;
	}

	int port = 17890;
	std::string IPstr = "10.148.229.242";
	RecvSocket = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
	if (RecvSocket == INVALID_SOCKET) {
		return -1;
	}
	// 设置超时
	struct timeval timeout;
	timeout.tv_sec = 1000;//秒
	timeout.tv_usec = 0;//微秒
	if (setsockopt(RecvSocket, SOL_SOCKET, SO_RCVTIMEO, (const char*)&timeout, sizeof(timeout)) < 0) {
		return -1;
	}
	int recvBufferSize = 2*1024 * 1024; // 10MB
	setsockopt(RecvSocket, SOL_SOCKET, SO_RCVBUF, (char*)&recvBufferSize, sizeof(recvBufferSize));

	RecvAddr.sin_family = AF_INET;
	RecvAddr.sin_port = htons(port);
	RecvAddr.sin_addr.s_addr = inet_addr(IPstr.c_str());

	iResult = ::bind(RecvSocket, (SOCKADDR *)& RecvAddr, sizeof(RecvAddr));
	if (iResult != 0) {
		wprintf(L"bind failed with error %d\n", WSAGetLastError());
		return -1;
	}

	// 客户端用于通信的Socket
	sock_Client = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP); // 创建客户端用于通信的Socket

	 // 服务器的地址数据结构
	addr_server.sin_family = AF_INET;
	addr_server.sin_port = htons(17888);//audio:17880 video:17890
	addr_server.sin_addr.S_un.S_addr = inet_addr(IPstr.c_str());
	//InitRTPParse(1);
	//std::thread t1(rtp_thread);
	//t1.detach();
	//videoread_thread();//测试接收视频RTP包
	//char rtpdata[12];
	//GetFirstRTPPacket(0, rtpdata);
	//printBinary((uint8_t*)rtpdata, 12);
	read_thread();//测试接收音频RTP包

	while (1)
	{
		Sleep(1);
	}

	closesocket(RecvSocket);
	WSACleanup();
	
}