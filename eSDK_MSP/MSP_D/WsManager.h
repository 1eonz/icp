//
// Created by zwx498385 on 2020/1/16.
//

#ifndef WSMANAGER_H
#define WSMANAGER_H
#pragma once

#include <memory>
#include <mutex>
#include <map>

class SslSession;
class NormalSession;

class WsManager
{
public:
	static WsManager* getInstance();
	~WsManager();
	void setSslFlag(bool flag) { sslFlag = flag; }
	bool getSslFlag() const { return sslFlag; }
	void AddSslSession(int cid, std::weak_ptr<SslSession>);
	void AddSession(int cid, std::weak_ptr<NormalSession>);
	std::weak_ptr<SslSession> getSslSession(int cid);
	std::weak_ptr<NormalSession> getNormalSession(int cid);
	void DeleteSession(int cid);
	void DelSslSession(int cid);
	void DelNormalSession(int cid);
	void closeSslSession(int cid);

	void send(int cid, const std::string& str);
	void sendAll(const std::string& str);
	void closeMsps(int cid);
	int closeAllMsps();
private:
	WsManager();
	WsManager(const WsManager&) = delete;
	WsManager& operator=(const WsManager&) = delete;

private:
	bool sslFlag;
	static WsManager* instance;
	std::map<int, std::weak_ptr<SslSession>> sslMap;
	std::map<int, std::weak_ptr<NormalSession>> normalMap;

	std::mutex sslMapLock;
	std::mutex normalMapLock;
};



#endif // !APPLICATIONCONTEXT_H


