//
// Created by zwx498385 on 2020/1/16.
//

#ifndef WSMANAGER_H
#define WSMANAGER_H
#pragma once

#include "websocket/websocketStdafx.h"
#include <memory>
#include <mutex>
#include <map>
#include <set>
#include <thread>
#include <atomic>
#include <vector>


#define YUVSTREAM_LISTEN_START_PORT_ID 17805
#define MAX_LISTEN_PORT_TRY_COUNT 50
#define YUVSTREAM_LISTEN_END_PORT_ID (YUVSTREAM_LISTEN_START_PORT_ID + MAX_LISTEN_PORT_TRY_COUNT - 1)

// V1121.09: 最近一次业务消息分发时间(GetTickCount64)，用于冻结/心跳检测
extern std::atomic<long long> g_lastBusinessDispatchMs;

class SslSession;
class NormalSession;
class MsgDispatcher;
class iListener;
class WsManager
{
public:
	static WsManager* getInstance();
	~WsManager();
	void setSslFlag(bool flag) { sslFlag = flag; }
	bool getSslFlag() const { return sslFlag; }
	void setWssflowSslFlag(bool flag) { wssflowSslFlag = flag; }
	bool getWssflowSslFlag() const { return wssflowSslFlag; }
	void AddSslSession(int cid, std::weak_ptr<SslSession>);
	void AddSession(int cid, std::weak_ptr<NormalSession>);
	std::weak_ptr<SslSession> getSslSession(int cid);
	std::weak_ptr<NormalSession> getNormalSession(int cid);
	void DeleteSession(int cid);
	void DelSslSession(int cid);
	void DelNormalSession(int cid);
	void closeSslSession(int cid);


	std::shared_ptr<iListener> AddYuvListener(int cid, int &port);
	void AddSslYuvSession(int iPort, std::shared_ptr<SslSession> pSession);
	bool hasYuvSession(int iPort);
	void AddNormalYuvSession(int iPort, std::shared_ptr<NormalSession> pSession);
	std::weak_ptr<SslSession> getSslYuvSession(int iPort);
	std::weak_ptr<NormalSession> getNormalYuvSession(int iPort);
	void ReleaseYuvSession(int cid);
	void DeleteYuvListener(int cid);
	void DeleteAllYuvListener();
	void closeSession(int cid);
	int getSessionPort(int cid);
	int getHasSendingPacketsCount(int iPort);
	int getHasSendingMeidaPacketsCount(int bid);

	void send(int cid, const std::string& str);
	void asyncSend(int cid, int length, unsigned char *buf);
	bool sendFlow(int iPort, unsigned char *buf, int length, std::shared_ptr<void> keepAlive = nullptr);
	void sendAll(const std::string& str);
	MsgDispatcher* getMsgDispatcher();
	void boradcastMsgToSelf(std::string strMsg);
private:
	WsManager();
	WsManager(const WsManager&) = delete;
	WsManager& operator=(const WsManager&) = delete;
	int getSessionPortInner(int cid);
	void monitorLoop();			// 9.3 周期性资源打点线程
	void shutdownYuvListeners();	// 统一停止并回收17805-17854监听线程(仅进程退出)

private:
	bool sslFlag;
	bool wssflowSslFlag;
	static WsManager* instance;
	std::mutex yuvPortLock;
	std::map<int, std::weak_ptr<SslSession>> sslMap;
	std::map<int, std::weak_ptr<NormalSession>> normalMap;
	std::map<int, std::weak_ptr<SslSession>> m_PortsslYuvListerSessionMap;//<port,SslSession*>
	std::map<int, std::weak_ptr<NormalSession>> m_PortnormalYuvListerSessionMap;//<port,NormalSession*>

	std::map<int, std::shared_ptr<iListener>> m_PortpListenerMap;//<port,Listener*> 由管理器统一持有，监听后常驻不销毁
	std::map<int, std::shared_ptr<boost::asio::io_context>> ioMap;//<port,io_context> 每端口只创建一次并复用
	std::set<int> idleSessionSet;//<port>
	std::map<int, std::shared_ptr<std::thread>> m_PortpListenerThreadMap;//<port,监听线程> 统一管理可join
	std::map<int, int> wssflowPortCidMap;//<port,cid>

	std::thread m_monitorThread;		// 9.3 资源打点线程
	std::atomic<bool> m_monitorStop;	// 打点线程退出标志

	std::mutex sslMapLock;
	std::mutex normalMapLock;
	std::mutex m_PortsslYuvListerSessionMapLock;
	std::mutex m_PortnormalYuvListerSessionMapLock;
};



#endif // !APPLICATIONCONTEXT_H


