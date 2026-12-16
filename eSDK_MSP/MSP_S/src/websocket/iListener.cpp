//
// Created by p00451414 on 2019/5/14.
//

#include "iListener.h"
#include "MspSStdafx.h"


/**
 * @ClassName iListener
 * @Description //TODO
 * @Author p00451414
 * @Date 2019/5/14 17:26
 * @Version 1.0
**/
boost::shared_mutex singleIdMutex;

iListener::iListener(const std::string &addressStr, unsigned short port, boost::asio::io_context &ioc) : m_type(0), m_cid(0)
{
    MSP_LOG_ERROR << "iListener server.ip = " << addressStr << ", server.port = " << port;
#if 0
    singleId = -1;
    acceptor_ = NULL;
    auto const address = boost::asio::ip::make_address(addressStr);

    acceptor_ = new boost::asio::ip::tcp::acceptor(ioc);
    boost::asio::ip::tcp::endpoint endpoint{address, port};
    boost::system::error_code ec;
#else
    singleId = -1;
    acceptor_ = NULL;
    char cBuf[64] = { 0 };
    snprintf(cBuf, 64, "%u", port);
    acceptor_ = new boost::asio::ip::tcp::acceptor(ioc, boost::asio::ip::tcp::endpoint(boost::asio::ip::tcp::v4(), port));
    boost::asio::ip::tcp::resolver resolver(ioc);
    boost::asio::ip::tcp::resolver::results_type endpoints = resolver.resolve(addressStr, std::string(cBuf));
    boost::asio::ip::tcp::endpoint endpoint = *endpoints.begin();
    boost::system::error_code ec;
#endif
    // Open the acceptor
    acceptor_->open(endpoint.protocol(), ec);
    if (ec) {
        MSP_LOG_ERROR << "acceptor open failed, ec = " << ec << ", msg = " << ec.message();
        return;

    }

    // Allow address reuse
    acceptor_->set_option(boost::asio::socket_base::reuse_address(true), ec);
    if (ec) {
        MSP_LOG_ERROR << "acceptor set option failed, ec = " << ec << ", msg = " << ec.message();
        return;
    }

    // Bind to the server address
    acceptor_->bind(endpoint, ec);
    if (ec) {
        MSP_LOG_ERROR << "acceptor bind failed, ec = " << ec << ", msg = " << ec.message();
        return;
    }
    // Start listening for connections
    acceptor_->listen(boost::asio::socket_base::max_listen_connections, ec);
    if (ec) {
        MSP_LOG_ERROR << "acceptor listen failed, ec = " << ec << ", msg = " << ec.message();
        return;
    }

}

iListener::~iListener() {
    delete acceptor_;
    acceptor_ = NULL;
}


void iListener::run() {
    if (!acceptor_->is_open()) {
        MSP_LOG_WARNING << "iListener is not run";
        return;
    }
    do_accept();

}

void iListener::setType(int iType)
{
    m_type = iType;
}

int iListener::getType()
{
	return m_type;
}

bool iListener::isSuccess()
{
	if (!acceptor_->is_open()) {
		return false;
	}
	return true;
}

void iListener::setCid(int val)
{
    m_cid = val;
}

bool iListener::updateSingleId(long id, bool isForced) {
    MSP_LOG_INFO << "TRY UpdateSingleId singleId = " << singleId << ", id = " << id << ", isForced = " << isForced;
    {
        UpgradeLock read(singleIdMutex);
        //如果非强制修改并且singleId不是-1，则不允许修改
        if (!(isForced || singleId == -1)) { 
            
            MSP_LOG_INFO << " UpdateSingleId failed ";
            return false;
        }
        UpgradedLock upgrade(read);
        singleId = id;
    }
    MSP_LOG_INFO << " UpdateSingleId successful ";
    return true;
}

bool  iListener::checkSingleId(long id) {
    MSP_LOG_INFO << "TRY checkSingleId singleId = " << singleId << ", id = " << id ;
    {
        UpgradeLock read(singleIdMutex);
        return id==singleId;
    }
}


bool iListener::resetSingleId(long id) {
    MSP_LOG_INFO << "TRY ResetSingleId singleId = " << singleId << ", id = " << id;
    {
        UpgradeLock read(singleIdMutex);
        if (id != singleId) {
            MSP_LOG_INFO << " ResetSingleId failed ";
            return false;
        }
        UpgradedLock upgrade(read);
        singleId = -1;
    }
    MSP_LOG_INFO << " ResetSingleId successful ";
    return true;

}


