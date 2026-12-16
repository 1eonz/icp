//
// Created by p00451414 on 2019/6/20.
//

#include "SslListener.h"
#include "SslSession.h"
#include <thread>
#include "WsManager.h"

SslListener::SslListener(const std::string &addressStr, unsigned short port, boost::asio::io_context &ioc) : iListener(
        addressStr, port, ioc) {
    ctx_ = new boost::asio::ssl::context(boost::asio::ssl::context::sslv23);
    load_server_certificate();
    LOG_INF << "SslListener build succeed";
}

SslListener::~SslListener() {
    delete ctx_;
    ctx_ = NULL;
}

void SslListener::do_accept() {
    auto sp = shared_from_this();
    acceptor_->async_accept([&, sp](const boost::system::error_code &ec, boost::asio::ip::tcp::socket peer) {
        if (ec) {
            LOG_ERR << "acceptor async accept failed, ec = " << ec << ", msg = " << ec.message();
            return;
        } else {
			LOG_INF << "async_accept";
            if (total != 0) {
                std::string msg = "this session has been downgraded";
                WsManager::getInstance()->send(total, msg);
                LOG_INF << "SslListener send this session has been downgraded";
            }
			long totalTemp = total.operator++();
			std::shared_ptr<SslSession> session = std::make_shared<SslSession>(std::move(peer), *ctx_, totalTemp);
			LOG_INF << "AddSslSession sessionID:" << totalTemp;
			WsManager::getInstance()->AddSslSession(totalTemp, session);
			session->run();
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
        LOG_ERR << "use_certificate_chain_file failed, ec = " << ec << ", msg = " << ec.message();
    }

    boost::system::error_code ec1;
    ctx_->use_rsa_private_key_file(keyFile, boost::asio::ssl::context::pem, ec1);
    if (ec1) {
        LOG_ERR << "use_private_key_file failed, ec = " << ec1 << ", msg = " << ec1.message();
        return;
    }
}
