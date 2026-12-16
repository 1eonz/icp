//
// Created by p00451414 on 2019/5/14.
//

#include "SslListener.h"
#include "SslSession.h"
#include "WsManager.h"
#include <thread>

/**
 * @ClassName SslListener
 * @Description //TODO
 * @Author p00451414
 * @Date 2019/5/14 17:26
 * @Version 1.0
**/


SslListener::SslListener(const std::string &addressStr, unsigned short port, boost::asio::io_context &ioc)
    : iListener(addressStr, port, ioc), m_iPort(port){
    ctx_ = new boost::asio::ssl::context(boost::asio::ssl::context::sslv23);
    load_server_certificate();
    MSP_LOG_INFO << "SslListener build succeed, port:" << port;
}

SslListener::~SslListener() {
    delete ctx_;
    ctx_ = NULL;
}

void SslListener::close_Listener()
{
    MSP_LOG_ENTER;
    acceptor_->close();
    MSP_LOG_EXIT;
}

void SslListener::do_accept() {
    MSP_LOG_INFO << "SslListener do_accept()";
    auto sp = shared_from_this();
    acceptor_->async_accept([&, sp](const boost::system::error_code &ec, boost::asio::ip::tcp::socket peer) {
        if (ec) {
            MSP_LOG_ERROR << "acceptor async accept failed, ec = " << ec << ", msg = " << ec.message();
            return;
        } else {
            long totalTemp;
			int iType = getType();
            std::shared_ptr<SslSession> session = nullptr;
            if (LISTENER_TYPE_BUSINESS == iType) {
                totalTemp = total.operator++();
                session = std::make_shared<SslSession>(std::move(peer), *ctx_, totalTemp, this);
            }
            else if (LISTENER_TYPE_YUVSTREAM == iType)
            {
                totalTemp = m_cid + 10;
                boost::asio::socket_base::send_buffer_size sendBufSize(1024 * 1024 * 100);
                peer.set_option(sendBufSize);
                session = std::make_shared<SslSession>(std::move(peer), *ctx_, totalTemp, this);
            }
			session->run();
			MSP_LOG_INFO << "SslListener do_accept get new socket, totalID=" << totalTemp << ", port=" << m_iPort << ", m_cid=" << m_cid <<", type=" << iType;
			if (m_iPort == 17803) {
				WsManager::getInstance()->AddSslSession(m_iPort, session);
			} else {
                if (LISTENER_TYPE_BUSINESS == iType) {
				    WsManager::getInstance()->AddSslSession(totalTemp, session);
                }
                else if (LISTENER_TYPE_YUVSTREAM == iType)
                {
                    WsManager::getInstance()->AddSslYuvSession(m_cid, session);
                }
            }
        }
        do_accept();
    });
}

void SslListener::load_server_certificate() {
    std::string certFile = "./cert/server.pem";

    std::string keyFile = "./cert/server.key";


    boost::system::error_code ec;


    ctx_->set_password_callback(
            [](std::size_t,
               boost::asio::ssl::context_base::password_purpose) {
                return "test";
            });

    ctx_->set_options(
            boost::asio::ssl::context::default_workarounds |
                    boost::asio::ssl::context::no_sslv2 |
                    boost::asio::ssl::context::single_dh_use);

    ctx_->use_certificate_chain_file(certFile, ec);
    if (ec) {
        MSP_LOG_ERROR << "use_certificate_chain_file failed, ec = " << ec << ", msg = " << ec.message();

    }


    boost::system::error_code ec1;
    ctx_->use_rsa_private_key_file(keyFile, boost::asio::ssl::context::pem, ec1);
    if (ec1) {
        MSP_LOG_ERROR << "use_private_key_file failed, ec = " << ec1 << ", msg = " << ec1.message();
        return;
    }
}

