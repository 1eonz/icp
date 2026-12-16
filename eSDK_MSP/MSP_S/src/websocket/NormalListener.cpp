//
// Created by p00451414 on 2019/5/14.
//

#include "NormalListener.h"
#include <thread>
#include "NormalSession.h"
#include "WsManager.h"
/**
 * @ClassName NormalListener
 * @Description //TODO
 * @Author p00451414
 * @Date 2019/5/14 17:27
 * @Version 1.0
**/

NormalListener::NormalListener(const std::string &addressStr, unsigned short port, boost::asio::io_context &ioc)
        : iListener(addressStr, port, ioc), m_iPort(port) {
}

NormalListener::~NormalListener() {

}


void NormalListener::close_Listener()
{
    MSP_LOG_INFO << "NormalListener::close_Listener(), cid = " << m_cid;
    acceptor_->close();
    acceptor_->get_io_service().stop();
}

void NormalListener::do_accept() {
    auto sp = shared_from_this();
    acceptor_->async_accept([&, sp](const boost::system::error_code &ec, boost::asio::ip::tcp::socket peer) {
        if (ec) {
            MSP_LOG_ERROR << "acceptor async accept failed, ec = " << ec << ", msg = " << ec.message();
            return;
        } else {
            long totalTemp;
            int iType = getType();
            std::shared_ptr<NormalSession> session = nullptr;
            if (LISTENER_TYPE_BUSINESS == iType) {
                if (total != 0) {
                    std::string msg = "this session has been downgraded";
                    WsManager::getInstance()->send(total, msg);
                }
                totalTemp = total.operator++();
                session = std::make_shared<NormalSession>(std::move(peer), totalTemp, this);
            }
            else if (LISTENER_TYPE_YUVSTREAM == iType)
            {
                totalTemp = m_cid + 10;
                boost::asio::socket_base::send_buffer_size sendBufSize(1024 * 1024 * 100);
                peer.set_option(sendBufSize);
                session = std::make_shared<NormalSession>(std::move(peer), totalTemp, this);
            }
			session->run();
            MSP_LOG_INFO << "NormalSession do_accept get new socket, totalID=" << totalTemp << ", port=" << m_iPort << ", m_cid=" << m_cid << ", type=" << iType;
			if (m_iPort == 17803) {
				WsManager::getInstance()->AddSession(m_iPort, session);
			}
			else {
				if (LISTENER_TYPE_BUSINESS == iType) {
					WsManager::getInstance()->AddSession(totalTemp, session);
				}
				else if (LISTENER_TYPE_YUVSTREAM == iType)
				{
					WsManager::getInstance()->AddNormalYuvSession(m_cid, session);
				}
			}
        }
        do_accept();
    });
}



