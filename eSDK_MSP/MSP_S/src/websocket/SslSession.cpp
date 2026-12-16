//
// Created by p00451414 on 2019/5/14.
//

#include "SslSession.h"
#include <boost/beast/websocket/ssl.hpp>
#include <memory>
#include "SslListener.h"

/**
 * @ClassName SslSession
 * @Description //TODO
 * @Author p00451414
 * @Date 2019/5/14 17:27
 * @Version 1.0
**/

SslSession::SslSession(boost::asio::ip::tcp::socket socket, boost::asio::ssl::context &ctx, long id,
                       SslListener *listener, int type) : iSession(id, listener, type){
    MSP_LOG_ENTER;
    MSP_LOG_INFO << "SslSession Initialize";
    socket_ = new boost::asio::ip::tcp::socket(std::move(socket));
    ws_ = new boost::beast::websocket::stream<boost::asio::ssl::stream<boost::asio::ip::tcp::socket & >>(*socket_, ctx);
    strand_ = new boost::asio::strand<boost::asio::io_context::executor_type>(ws_->get_executor());
    MSP_LOG_EXIT;
}

SslSession::~SslSession() {
    MSP_LOG_ENTER;
    // ws_ holds a reference to socket_ (ssl::stream<tcp::socket&>), so it must be
    // destroyed before socket_ is released. The members are owned by iSession and
    // are set to nullptr here so that ~iSession does not delete them twice.
    delete ws_;
    ws_ = nullptr;
    delete strand_;
    strand_ = nullptr;
    delete buffer_;
    buffer_ = nullptr;
    delete socket_;
    socket_ = nullptr;
    MSP_LOG_EXIT;
}

void SslSession::close()
{
    MSP_LOG_ENTER;
    if (!isClosed()) {
        socket_->close();
    }
    MSP_LOG_EXIT;
}

void SslSession::run() {
    MSP_LOG_INFO << "SslSession run";
    auto sp = shared_from_this();
    ws_->next_layer().async_handshake(boost::asio::ssl::stream_base::server,
            boost::asio::bind_executor(*strand_,
                    [&, sp](boost::system::error_code ec) {
                        MSP_LOG_INFO << "SslSession(" << id << ") async_handshake";
                        if (ec) {
                            MSP_LOG_ERROR << "SslSession(" << id << ") async_handshake failed, ec = " << ec << ", msg = " << ec.message();
                            return;
                        }


                        boost::beast::http::async_read(ws_->next_layer(), *buffer_, *req_,
                                boost::asio::bind_executor(*strand_,
                                        [&, sp](boost::beast::error_code ec1, std::size_t bytes_transferred) {
                                            MSP_LOG_INFO << "SslSession(" << id << ") async_read";
                                            std::string msg(boost::beast::buffers_to_string(buffer_->data()));
                                            if (ec1) {
                                                MSP_LOG_ERROR << "SslSession(" << id << ") http async_read failed, ec = " << ec1
                                                            << ", msg = " << ec1.message();
                                                return;
                                            }
                                            if (!boost::beast::websocket::is_upgrade(*req_)) {
                                                MSP_LOG_ERROR << "SslSession(" << id << ") request is not upgraded to websocket request";
                                                return;
                                            }
                                            buffer_->consume(buffer_->size());
                                            ws_->async_accept(*req_, boost::asio::bind_executor(*strand_,
                                                    [&, sp](boost::system::error_code ec2) {
                                                        MSP_LOG_INFO << "SslSession async_accept";
                                                        if (ec2) {
                                                            MSP_LOG_ERROR
                                                                << "SslSession(" << id << ") acceptor async accept failed, ec = "
                                                                        << ec2 << ", msg = " << ec2.message();
                                                            return;
                                                        }
                                                        process();
                                                        MSP_LOG_INFO << "process(" << id << ") out iCloseFlag=" << iCloseFlag;
                                                    }));
                                        }));
                    }));
	MSP_LOG_INFO << "SslSession run exit";
}




