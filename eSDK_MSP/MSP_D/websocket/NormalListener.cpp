//
// Created by p00451414 on 2019/6/20.
//

#include "NormalListener.h"
#include "NormalSession.h"
#include <thread>
#include "WsManager.h"


NormalListener::NormalListener(const std::string &addressStr, unsigned short port, boost::asio::io_context &ioc)
        : iListener(addressStr, port, ioc) {
}

NormalListener::~NormalListener() {

}


void NormalListener::do_accept() {
    LOG_INF << "do_accept";
    auto sp = shared_from_this();
    acceptor_->async_accept([&, sp](const boost::system::error_code &ec, boost::asio::ip::tcp::socket peer) {
        if (ec) {
            LOG_ERR << "acceptor async accept failed, ec = " << ec << ", msg = " << ec.message();
            return;
        } else {
            // Create the session and run it
            /*boost::beast::flat_buffer buffer;
            boost::beast::http::request<boost::beast::http::string_body> req;
            boost::beast::http::read(peer, buffer, req);*/
            LOG_INF << "async_accept";
            if (total != 0) {
                std::string msg = "this session has been downgraded";
                WsManager::getInstance()->send(total, msg);
                LOG_INF << "SslListener send this session has been downgraded";
            }
			long totalTemp = total.operator++();
			std::shared_ptr<NormalSession> session = std::make_shared<NormalSession>(std::move(peer), totalTemp);
			WsManager::getInstance()->AddSession(totalTemp, session);
			session->run();
        }
        do_accept();
    });
}

