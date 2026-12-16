//
// Created by p00451414 on 2019/5/14.
//

#include "SslSession.h"
#include <boost/beast/websocket/ssl.hpp>
#include <memory>
#include "SslListener.h"
#include "json/include/json.h"

extern char *g_pMspVersion;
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
                        MSP_LOG_INFO << "SslSession async_handshake";
                        if (ec) {
                            MSP_LOG_ERROR << "async_handshake failed, ec = " << ec << ", msg = " << ec.message();
                            return;
                        }


                        boost::beast::http::async_read(ws_->next_layer(), *buffer_, *req_,
                                boost::asio::bind_executor(*strand_,
                                        [&, sp](boost::beast::error_code ec1, std::size_t bytes_transferred) {
                                            MSP_LOG_INFO << "SslSession async_read";
                                            std::string msg(boost::beast::buffers_to_string(buffer_->data()));
                                            if (ec1) {
                                                MSP_LOG_ERROR << "SslSession http async_read failed, ec = " << ec1
                                                            << ", msg = " << ec1.message();
                                                return;
                                            }
                                            if (!boost::beast::websocket::is_upgrade(*req_)) {
                                                MSP_LOG_ERROR
                                                    << "SslSession request is not upgraded to websocket request";
                                                return;
                                            }
                                            buffer_->consume(buffer_->size());
                                            ws_->async_accept(*req_, boost::asio::bind_executor(*strand_,
                                                    [&, sp](boost::system::error_code ec2) {
                                                        MSP_LOG_INFO << "SslSession async_accept";
                                                        if (ec2) {
                                                            MSP_LOG_ERROR
                                                                << "SslSession acceptor async accept failed, ec = "
                                                                        << ec2 << ", msg = " << ec2.message();
                                                            return;
                                                        }
                                                        Json::Value jsonMsg;
                                                        jsonMsg["rsp"] = Json::Value("196608");
                                                        jsonMsg["msgType"] = Json::Value("MspServiceStartUp");
                                                        jsonMsg["version"] = Json::Value(std::string(g_pMspVersion));
                                                        jsonMsg["expired"] = Json::Value(false);
                                                        try {
                                                            std::shared_ptr<std::string> buf(std::make_shared<std::string>(jsonMsg.toStyledString()));
                                                            MSP_LOG_INFO << "start send to web message:" << jsonMsg.toStyledString();
                                                            WriteLock sendLock(getSendMutex());
                                                            ws_->async_write(boost::asio::buffer(*buf),
                                                            boost::asio::bind_executor(*strand_, [&, sp, buf](boost::system::error_code ec1,
                                                            std::size_t bytes_transferred1) {
                                                                boost::ignore_unused(bytes_transferred1);
                                                                if (ec1) {
                                                                    MSP_LOG_ERROR << "async write failed, ec = " << ec1 << ", msg = "
                                                                        << ec1.message();
                                                                    return;
                                                                }
                                                                // Clear the buffer
                                                                buffer_->consume(buffer_->size());
                                                                process();
                                                            }));
                                                        }
                                                        catch (...) {
                                                            MSP_LOG_ERROR << "process excepton!";
                                                        }
                                                        MSP_LOG_INFO << "process() out iCloseFlag=" << iCloseFlag;
                                                    }));
                                        }));
                    }));
	MSP_LOG_INFO << "SslSession run exit";
}




