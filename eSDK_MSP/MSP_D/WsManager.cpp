#include "WsManager.h"
#include "websocket/SslSession.h"
#include "websocket/NormalSession.h"

WsManager* WsManager::instance = nullptr;

WsManager* WsManager::getInstance() {
	static std::once_flag s_flag;
	std::call_once(s_flag, [&]() {
		instance = new WsManager;
	});
	return instance;
}

WsManager::WsManager() : sslFlag(false) 
{

}

WsManager::~WsManager() {
	MSP_LOG_ENTER;
	if (instance) {
		delete instance;
		instance = nullptr;
	}
	MSP_LOG_EXIT;
}

void WsManager::AddSslSession(int cid, std::weak_ptr<SslSession> session)
{
	LOG_INF << "AddSslSession cid: " << cid;
	sslMapLock.lock();
	sslMap.insert(std::make_pair(cid, session));
	sslMapLock.unlock();
}

void WsManager::AddSession(int cid, std::weak_ptr<NormalSession> session)
{
	LOG_INF << "AddSession cid: " << cid;
	normalMapLock.lock();
	normalMap.insert(std::make_pair(cid, session));
	normalMapLock.unlock();
}

void WsManager::DeleteSession(int cid)
{
	if (sslFlag) {
		DelSslSession(cid);
	} else {
		DelNormalSession(cid);
	}
}

void WsManager::DelSslSession(int cid)
{
	sslMapLock.lock();
	auto it = sslMap.find(cid);
	if (it != sslMap.end()) {
		LOG_INF << "DelSslSession cid: " << cid;
		sslMap.erase(it);
	}
	sslMapLock.unlock();
}

void WsManager::DelNormalSession(int cid)
{
	normalMapLock.lock();
	auto it = normalMap.find(cid);
	if (it != normalMap.end()) {
		LOG_INF << "DeleteSession cid: " << cid;
		normalMap.erase(it);
	}
	normalMapLock.unlock();
}

std::weak_ptr<SslSession> WsManager::getSslSession(int cid)
{
	sslMapLock.lock();
	auto it = sslMap.find(cid);
	if (it != sslMap.end()) {
		LOG_INF << "getSslSession cid: " << cid;
		sslMapLock.unlock();
		return it->second;
	}
	sslMapLock.unlock();
	std::weak_ptr<SslSession> session;
	return session;
}

std::weak_ptr<NormalSession> WsManager::getNormalSession(int cid)
{
	normalMapLock.lock();
	auto it = normalMap.find(cid);
	if (it != normalMap.end()) {
		normalMapLock.unlock();
		LOG_INF << "getNormalSession cid: " << cid;
		return it->second;
	}
	normalMapLock.unlock();
	std::weak_ptr<NormalSession> session;
	return session;
}

void WsManager::send(int cid, const std::string& str)
{
	if (sslFlag) {
		std::weak_ptr<SslSession> session = this->getSslSession(cid);
		if (auto spt = session.lock()) {
			spt->send(str);
		} else {
			LOG_INF << "send ssl error cid: " << cid;
		}
	} else {
		std::weak_ptr<NormalSession> session = this->getNormalSession(cid);
		if (auto spt = session.lock()) {
			spt->send(str);
		} else {
			LOG_INF << "send error cid: " << cid;
		}
	}
}

int WsManager::closeAllMsps()
{
	int ret = -1;
	if (sslFlag) {
		sslMapLock.lock();
		auto it = sslMap.begin();
		while (it != sslMap.end()) {
			LOG_INF << "get sslSession closeMsps, cid: " << it->first;
			std::weak_ptr<SslSession> session = it->second;
			if (auto spt = session.lock()) {
				spt->closeMsps();
				sslMapLock.unlock();
				ret = 0;
				return ret;
			} else {
				LOG_INF << "closeMsps failure, session is null.";
			}
			it++;
		} 
		LOG_WRN << "[closeMsps] failure, not one sslSession exist,";
		sslMapLock.unlock();
	}
	else {
		normalMapLock.lock();
		auto it = normalMap.begin();
		while (it != normalMap.end()) {
			LOG_INF << "get normalSession closeMsps, cid: " << it->first;
			std::weak_ptr<NormalSession> session = it->second;
			if (auto spt = session.lock()) {
				spt->closeMsps();
				normalMapLock.unlock();
				ret = 0;
				return ret;
			}
			else {
				LOG_INF << "closeMsps failure, session is null.";
			}
			it++;
		}
		LOG_WRN << "[closeMsps] failure, not one normalSession exist,";
		normalMapLock.unlock();
	}
	return ret;
}

void WsManager::sendAll(const std::string& str)
{
	if (sslFlag) {
		std::weak_ptr<SslSession> session;
		sslMapLock.lock();
		auto it = sslMap.begin();
		while (it != sslMap.end()) {
			LOG_INF << "send msg to SslSession cid: " << it->first;
			session = it->second;
			if (auto spt = session.lock()) {
				spt->send(str);
			} else {
				LOG_INF << "send msg to SslSession failure, error cid: " << it->first;
			}
			it++;
		}
		sslMapLock.unlock();
	} else {
		std::weak_ptr<NormalSession> session;
		normalMapLock.lock();
		auto it = normalMap.begin();
		while (it != normalMap.end()) {
			LOG_INF << "send msg to NormalSession cid: " << it->first;
			session = it->second;
			if (auto spt = session.lock()) {
				spt->send(str);
			} else {
				LOG_INF << "send msg to NormalSession failure, error cid: " << it->first;
			}
		}
		normalMapLock.unlock();
	}
}

void WsManager::closeMsps(int cid)
{
	if (sslFlag) {
		std::weak_ptr<SslSession> session = this->getSslSession(cid);
		if (auto spt = session.lock()) {
			spt->closeMsps();
		}
		else {
			LOG_INF << "close  ssl failure, cid: " << cid;
		}
	} else {
		std::weak_ptr<NormalSession> session = this->getNormalSession(cid);
		if (auto spt = session.lock()) {
			spt->closeMsps();
		}
		else {
			LOG_INF << "close  ssl failure, cid: " << cid;
		}
	}
	
}

void WsManager::closeSslSession(int cid)
{
	if (sslFlag) {
		std::weak_ptr<SslSession> session = this->getSslSession(cid);
		if (auto spt = session.lock()) {
			spt->closeMsps();
			spt->close();
		}
		else {
			LOG_INF << "close  ssl failure, cid: " << cid;
		}
	} else {
		std::weak_ptr<NormalSession> session = this->getNormalSession(cid);
		if (auto spt = session.lock()) {
			spt->closeMsps();
			spt->close();
		}
		else {
			LOG_INF << "close  ssl failure, cid: " << cid;
		}
	}
	
}
