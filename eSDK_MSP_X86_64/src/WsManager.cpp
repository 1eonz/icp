#include "WsManager.h"
#include "websocket/iListener.h"
#include "websocket/SslSession.h"
#include "websocket/NormalSession.h"
#include "websocket/SslListener.h"
#include "websocket/NormalListener.h"
#include "MsgDispatcher.h"
#include <boost/thread/thread.hpp>

WsManager* WsManager::instance = nullptr;

WsManager* WsManager::getInstance() {
	static std::once_flag s_flag;
	std::call_once(s_flag, [&]() {
		instance = new WsManager;
	});
	return instance;
}

WsManager::WsManager() : sslFlag(false)
, yuvStreamPortSerial(YUVSTREAM_LISTEN_START_PORT_ID)
{
	sslMap.clear();
	normalMap.clear();
	m_PortsslYuvListerSessionMap.clear();
	m_PortnormalYuvListerSessionMap.clear();

	m_PortpListenerMap.clear();
	ioMap.clear();
	threadMap.clear();
	wssflowPortCidMap.clear();
	idleSessionSet.clear();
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
	MSP_LOG_INFO << "AddSslSession cid: " << cid;
	sslMapLock.lock();
	auto it = sslMap.find(cid);
	if (it != sslMap.end()) {
		sslMap.erase(it);
	}
	sslMap.insert(std::make_pair(cid, session));
	sslMapLock.unlock();
}

void WsManager::AddSession(int cid, std::weak_ptr<NormalSession> session)
{
	MSP_LOG_INFO << "AddSession cid: " << cid;
	normalMapLock.lock();
	auto it = normalMap.find(cid);
	if (it != normalMap.end()) {
		normalMap.erase(it);
	}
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
		MSP_LOG_INFO << "DelSslSession cid: " << cid;
		sslMap.erase(it);
	}
	sslMapLock.unlock();
}

void WsManager::DelNormalSession(int cid)
{
	normalMapLock.lock();
	auto it = normalMap.find(cid);
	if (it != normalMap.end()) {
		MSP_LOG_INFO << "DeleteSession cid: " << cid;
		normalMap.erase(it);
	}
	normalMapLock.unlock();
}

MsgDispatcher* WsManager::getMsgDispatcher()
{
	int id = 0;
	MsgDispatcher* pMsgDispatcher = NULL;
	if (sslFlag) {
		sslMapLock.lock();
		auto it = sslMap.begin();
		while (it != sslMap.end()) {
			MSP_LOG_INFO << "SslSession getMsgDispatcher cid[" << it->first << "]";
			std::weak_ptr<SslSession> session = it->second;
			if (auto spt = session.lock()) {
				if (id <= it->first) {
					id = it->first;
					pMsgDispatcher = spt->getMsgDispatcher();
				}
			}
			else {
				MSP_LOG_INFO << "WsManager get sslSession MsgDispatcher failure, cid: " << it->first;
			}
			it++;
		}
		sslMapLock.unlock();
	}
	else {
		normalMapLock.lock();
		auto itNormal = normalMap.begin();
		while (itNormal != normalMap.end()) {
			MSP_LOG_INFO << "NormalSession getMsgDispatcher cid[" << itNormal->first << "]";
			std::weak_ptr<NormalSession> session = itNormal->second;
			if (auto spt = session.lock()) {
				if (id <= itNormal->first) {
					id = itNormal->first;
					pMsgDispatcher = spt->getMsgDispatcher();
				}
			}
			else {
				MSP_LOG_INFO << "WsManager get normalSession MsgDispatcher failure, cid: " << itNormal->first;
			}
			itNormal++;
		}
		normalMapLock.unlock();
	}
	return pMsgDispatcher;
}

std::weak_ptr<SslSession> WsManager::getSslSession(int cid)
{
	sslMapLock.lock();
	auto it = sslMap.find(cid);
	if (it != sslMap.end()) {
		MSP_LOG_INFO << "getSslSession cid: " << cid;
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
		MSP_LOG_INFO << "getSslSession cid: " << cid;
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
			MSP_LOG_INFO << "send ssl failure cid: " << cid;
		}
	} else {
		std::weak_ptr<NormalSession> session = this->getNormalSession(cid);
		if (auto spt = session.lock()) {
			spt->send(str);
		} else {
			MSP_LOG_INFO << "send failure cid: " << cid;
		}
	}
}

void WsManager::asyncSend(int cid, int length, unsigned char *buf)
{
	if (sslFlag) {
		std::weak_ptr<SslSession> session = this->getSslSession(cid);
		if (auto spt = session.lock()) {
			spt->sendBuf(buf, length);
		} else {
			MSP_LOG_INFO << "send ssl failure cid: " << cid;
		}
	}
	else {
		std::weak_ptr<NormalSession> session = this->getNormalSession(cid);
		if (auto spt = session.lock()) {
			spt->sendBuf(buf, length);
		} else {
			MSP_LOG_INFO << "send failure cid: " << cid;
		}
	}
}

int WsManager::getHasSendingMeidaPacketsCount(int bid) {
	if (sslFlag) {
		std::weak_ptr<SslSession> session = this->getSslSession(bid);
		if (auto spt = session.lock()) {
			return spt->getWillSendPacketsCount();
		}
		else {
			MSP_LOG_INFO << "getHasSendingMeidaPacketsCount failure bid: " << bid;
			return -1;
		}
	}
	else {
		std::weak_ptr<NormalSession> session = this->getNormalSession(bid);
		if (auto spt = session.lock()) {
			return spt->getWillSendPacketsCount();
		}
		else {
			MSP_LOG_INFO << "getHasSendingMeidaPacketsCount failure bid: " << bid;
			return -1;
		}
	}
}

 
int WsManager::getHasSendingPacketsCount(int iPort) {
	if (true == wssflowSslFlag) {
		std::weak_ptr<SslSession> session = this->getSslYuvSession(iPort);
		if (auto spt = session.lock()) {
			return spt->getWillSendPacketsCount();
		}
		else {
			MSP_LOG_INFO << "getHasSendingPacketsCount failure, iPort: " << iPort;
			return 0;
		}
	}
	else {
		std::weak_ptr<NormalSession> session = this->getNormalYuvSession(iPort);
		if (auto spt = session.lock()) {
			return spt->getWillSendPacketsCount();
		}
		else {
			MSP_LOG_INFO << "getHasSendingPacketsCount failure, iPort: " << iPort;
			return 0;
		}
	}
 
}
 
void WsManager::sendFlow(int iPort, unsigned char *buf, int length)
{
	if (true == wssflowSslFlag) {
		std::weak_ptr<SslSession> session = this->getSslYuvSession(iPort);
		if (auto spt = session.lock()) {
			spt->sendBuf(buf, length);
		}
		else {
			MSP_LOG_INFO << "send wssflow ssl failure, iPort: " << iPort;
		}
	}
	else {
		std::weak_ptr<NormalSession> session = this->getNormalYuvSession(iPort);
		if (auto spt = session.lock()) {
			spt->sendBuf(buf, length);
		}
		else {
			MSP_LOG_INFO << "send wssflow failure, iPort: " << iPort;
		}
	}
}
 
void WsManager::closeSession(int cid)
{
	int iPort = -1;
	auto itPortMap = wssflowPortCidMap.begin();
	while (itPortMap != wssflowPortCidMap.end()) {
		if (cid == itPortMap->second) {
			iPort = itPortMap->first;
			break;
		}
		itPortMap++;
	}
	if (sslFlag) {
		std::weak_ptr<SslSession> session = this->getSslYuvSession(iPort);
		if (auto spt = session.lock()) {
			spt->close();
		}
		else {
			MSP_LOG_INFO << "close wssflow ssl failure, cid: " << cid;
		}
	}
	else {
		std::weak_ptr<NormalSession> session = this->getNormalYuvSession(iPort);
		if (auto spt = session.lock()) {
			spt->close();
		}
		else {
			MSP_LOG_INFO << "close wssflow failure, cid: " << cid;
		}
	}
}

void WsManager::sendAll(const std::string& str)
{
	sslMapLock.lock();
	auto it = sslMap.begin();
	while (it != sslMap.end()) {
		MSP_LOG_INFO << "SslSession cid[" << it->first << "], send msg:" << str;
		std::weak_ptr<SslSession> session = it->second;
		if (auto spt = session.lock()) {
			spt->send(str);
		}
		else {
			MSP_LOG_INFO << "send ssl failure, cid: " << it->first;
		}
		it++;
	}
	sslMapLock.unlock();
	normalMapLock.lock();
	auto itNormal = normalMap.begin();
	while (itNormal != normalMap.end()) {
		MSP_LOG_INFO << "NormalSession cid[" << itNormal->first << "], send msg:" << str;
		std::weak_ptr<NormalSession> session = itNormal->second;
		if (auto spt = session.lock()) {
			spt->send(str);
		}
		else {
			MSP_LOG_INFO << "send normal socket failure, cid: " << itNormal->first;
		}
		itNormal++;
	}
	normalMapLock.unlock();
}

std::weak_ptr<SslSession> WsManager::getSslYuvSession(int iPort)
{
	m_PortsslYuvListerSessionMapLock.lock();
	auto it = m_PortsslYuvListerSessionMap.find(iPort);
	if (it != m_PortsslYuvListerSessionMap.end()) {
		m_PortsslYuvListerSessionMapLock.unlock();
		return it->second;
	}
	m_PortsslYuvListerSessionMapLock.unlock();
	std::weak_ptr<SslSession> session;
	return session;
}

std::weak_ptr<NormalSession> WsManager::getNormalYuvSession(int iPort)
{
	m_PortnormalYuvListerSessionMapLock.lock();
	auto it = m_PortnormalYuvListerSessionMap.find(iPort);
	if (it != m_PortnormalYuvListerSessionMap.end()) {
		m_PortnormalYuvListerSessionMapLock.unlock();
		return it->second;
	}
	m_PortnormalYuvListerSessionMapLock.unlock();
	std::weak_ptr<NormalSession> session;
	return session;
}

void WsManager::AddSslYuvSession(int iPort, std::shared_ptr<SslSession> pSession)
{
	MSP_LOG_INFO << "AddSslYuvSession Port: " << iPort;
	m_PortsslYuvListerSessionMapLock.lock();
	auto it = m_PortsslYuvListerSessionMap.find(iPort);
	if (it != m_PortsslYuvListerSessionMap.end()) {
		m_PortsslYuvListerSessionMap.erase(it);
	}
	m_PortsslYuvListerSessionMap.insert(std::make_pair(iPort, pSession));
	m_PortsslYuvListerSessionMapLock.unlock();
}

void WsManager::AddNormalYuvSession(int iPort, std::shared_ptr<NormalSession> pSession)
{
	MSP_LOG_INFO << "AddNormalYuvSession Port: " << iPort;
	m_PortnormalYuvListerSessionMapLock.lock();
	auto it = m_PortnormalYuvListerSessionMap.find(iPort);
	if (it != m_PortnormalYuvListerSessionMap.end()) {
		m_PortnormalYuvListerSessionMap.erase(it);
	}
	m_PortnormalYuvListerSessionMap.insert(std::make_pair(iPort, pSession));
	m_PortnormalYuvListerSessionMapLock.unlock();
}

std::shared_ptr<iListener> WsManager::AddYuvListener(int cid, int &port)
{
	std::shared_ptr<boost::asio::io_context> iocc = std::make_shared<boost::asio::io_context>(1);
	boost::asio::io_context ioc;
	std::shared_ptr<iListener> listener = nullptr;
	std::map<int, int>::iterator itMap;
	//使用空闲的webserver
	while (0 < idleSessionSet.size()) {
		auto itSet = idleSessionSet.begin();
		int iPort = *itSet;
		port = iPort;
		idleSessionSet.erase(itSet);

		auto itPortpListenerMap = m_PortpListenerMap.find(iPort);
		if (itPortpListenerMap != m_PortpListenerMap.end()) {
			weak_ptr<iListener> pListener = itPortpListenerMap->second;
			if (auto spt = pListener.lock()) {
				listener = spt;
				wssflowPortCidMap.insert(make_pair(iPort, cid));
				return listener;
			}
		}
		MSP_LOG_ERROR << "AddWssflowSslListener failure, cid=" << cid << ", idle iPort:" << iPort << " not have session.";
	}
	for (int iCount = 0; iCount < MAX_LISTEN_PORT_TRY_COUNT; iCount++) {//连续监听50个端口都失败，返回失败
		//wssflow监听端口管理
		itMap = wssflowPortCidMap.find(yuvStreamPortSerial);
		while (itMap != wssflowPortCidMap.end()) {
			yuvStreamPortSerial++;
			//yuvStreamPortSerial %= 1000;
			itMap = wssflowPortCidMap.find(yuvStreamPortSerial);
		}
		if (true == wssflowSslFlag) {
			MSP_LOG_INFO << "AddSslWssflowListener cid:" << cid << " port:" << yuvStreamPortSerial;
			listener = std::make_shared<SslListener>("127.0.0.1", yuvStreamPortSerial, *iocc);
			if (false == listener->isSuccess()) {
				MSP_LOG_INFO << "AddWssflowSslListener failure, cid: " << cid;
				continue;
			}
			listener->setType(LISTENER_TYPE_YUVSTREAM);
		}
		else {
			MSP_LOG_INFO << "AddNormalWssflowListener cid:" << cid << " port:" << yuvStreamPortSerial;
			listener = std::make_shared<NormalListener>("127.0.0.1", yuvStreamPortSerial, *iocc);
			if (false == listener->isSuccess()) {
				MSP_LOG_INFO << "AddWssflowNormalListener failure, cid: " << cid;
				continue;
			}
			listener->setType(LISTENER_TYPE_YUVSTREAM);
		}
 
		wssflowPortCidMap.insert(make_pair(yuvStreamPortSerial, cid));
		listener->setCid(yuvStreamPortSerial);
		std::shared_ptr<boost::thread> pwsThread = std::make_shared<boost::thread>([&](std::shared_ptr<iListener> pListener, std::shared_ptr<boost::asio::io_context> pIoc) {
			MSP_LOG_INFO << "Start new AddWssflowListener thread";
			pListener->run();
			pIoc->run();
			MSP_LOG_INFO << "AddWssflowListener thread Stop";
			}, listener, iocc);
		pwsThread->detach();
		m_PortpListenerMap.insert(std::make_pair(yuvStreamPortSerial, listener));
		//ioMap.insert(std::make_pair(cid, iocc));
		MSP_LOG_INFO << "AddWssflowListener over cid: " << cid;
		port = yuvStreamPortSerial;
		break;
	}
	return listener;
}

void WsManager::ReleaseYuvSession(int cid)
{
	int iPort = getSessionPort(cid);
	auto itPortMap = wssflowPortCidMap.find(iPort);
	if (itPortMap != wssflowPortCidMap.end()) {
		MSP_LOG_INFO << "ReleaseYuvSession wssflowPort:" << iPort << " cid: " << cid;
		wssflowPortCidMap.erase(itPortMap);
		idleSessionSet.insert(iPort);
	}
	if (true == wssflowSslFlag) {
		m_PortsslYuvListerSessionMapLock.lock();
		auto it = m_PortsslYuvListerSessionMap.find(iPort);
		if (it != m_PortsslYuvListerSessionMap.end()) {
			MSP_LOG_INFO << "Release SslWssflowSession cid: " << cid << ", port: " << iPort;
			m_PortsslYuvListerSessionMap.erase(it);
		}
		m_PortsslYuvListerSessionMapLock.unlock();
	}
	else {
		m_PortnormalYuvListerSessionMapLock.lock();
		auto it = m_PortnormalYuvListerSessionMap.find(iPort);
		if (it != m_PortnormalYuvListerSessionMap.end()) {
			MSP_LOG_INFO << "Release NormalWssflowSession cid: " << cid << ", port: " << iPort;
			m_PortnormalYuvListerSessionMap.erase(it);
		}
		m_PortnormalYuvListerSessionMapLock.unlock();
	}
}

void WsManager::DeleteYuvListener(int cid)
{
	MSP_LOG_INFO << "DeleteWssflowListener Entry cid: " << cid;
	int iPort = getSessionPort(cid);

	auto itPortMap = wssflowPortCidMap.find(iPort);
	if (itPortMap != wssflowPortCidMap.end()) {
		MSP_LOG_INFO << "wssflowPortCidMap Delete wssflowPort:" << iPort << " cid: " << cid;
		wssflowPortCidMap.erase(itPortMap);
	}

	auto itPortpListenerMap = m_PortpListenerMap.find(iPort);
	if (itPortpListenerMap != m_PortpListenerMap.end()) {
		weak_ptr<iListener> pListener = itPortpListenerMap->second;
		if (auto spt = pListener.lock()) {
			MSP_LOG_INFO << "DeleteWssflowListener cid: " << cid;
			spt->close_Listener();;
		}
		m_PortpListenerMap.erase(itPortpListenerMap);
	}

	auto itIoMap = ioMap.find(cid);
	if (itIoMap != ioMap.end()) {
		MSP_LOG_INFO << "DeleteWssflowIocontext cid: " << cid;
		std::weak_ptr<boost::asio::io_context> pIoc = itIoMap->second;
		if (auto spt = pIoc.lock()) {
			spt->stop();
		}
		ioMap.erase(itIoMap);
	}
}

void WsManager::DeleteAllYuvListener()
{
	auto itPortMap = wssflowPortCidMap.begin();
	while (itPortMap != wssflowPortCidMap.end()) {
		MSP_LOG_INFO << "wssflowPortCidMap Delete wssflowPort:" << itPortMap->first << " cid: " << itPortMap->second;
		idleSessionSet.insert(itPortMap->first);
		wssflowPortCidMap.erase(itPortMap++);
	}
	m_PortnormalYuvListerSessionMapLock.lock();
	m_PortnormalYuvListerSessionMap.clear();
	m_PortnormalYuvListerSessionMapLock.unlock();
	m_PortsslYuvListerSessionMapLock.lock();
	m_PortsslYuvListerSessionMap.clear();
	m_PortsslYuvListerSessionMapLock.unlock();
}

int WsManager::getSessionPort(int cid)
{
	int iPort = -1;
	auto itPortMap = wssflowPortCidMap.begin();
	while (itPortMap != wssflowPortCidMap.end()) {
		if (cid == itPortMap->second) {
			iPort = itPortMap->first;
			break;
		}
		itPortMap++;
	}
	return iPort;
}