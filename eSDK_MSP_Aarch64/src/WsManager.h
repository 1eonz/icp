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


#define YUVSTREAM_LISTEN_START_PORT_ID 17805
#define MAX_LISTEN_PORT_TRY_COUNT 50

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


	std::shared_ptr<iListener> AddYuvListener(int cid, int &port);
	void AddSslYuvSession(int iPort, std::shared_ptr<SslSession> pSession);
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
	void sendFlow(int iPort, unsigned char *buf, int length);
	void sendAll(const std::string& str);
	MsgDispatcher* getMsgDispatcher();
private:
	WsManager();
	WsManager(const WsManager&) = delete;
	WsManager& operator=(const WsManager&) = delete;

private:
	bool sslFlag;
	bool wssflowSslFlag;
	static WsManager* instance;
	int yuvStreamPortSerial;
	std::map<int, std::weak_ptr<SslSession>> sslMap;
	std::map<int, std::weak_ptr<NormalSession>> normalMap;
	std::map<int, std::weak_ptr<SslSession>> m_PortsslYuvListerSessionMap;//<port,SslSession*>
	std::map<int, std::weak_ptr<NormalSession>> m_PortnormalYuvListerSessionMap;//<port,NormalSession*>

	std::map<int, std::weak_ptr<iListener>> m_PortpListenerMap;//<port,Listener*>
	std::map<int, std::shared_ptr<boost::asio::io_context>> ioMap;
	std::set<int> idleSessionSet;//<port>
	std::map<int, std::shared_ptr<boost::thread>> threadMap;
	std::map<int, int> wssflowPortCidMap;//<port,cid>

	std::mutex sslMapLock;
	std::mutex normalMapLock;
	std::mutex m_PortsslYuvListerSessionMapLock;
	std::mutex m_PortnormalYuvListerSessionMapLock;
};



#endif // !APPLICATIONCONTEXT_H


