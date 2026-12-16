//
// Created by p00451414 on 2019/5/14.
//

#include "NormalSession.h"
#include "NormalListener.h"

/**
 * @ClassName NormalSession
 * @Description //TODO
 * @Author p00451414
 * @Date 2019/5/14 17:27
 * @Version 1.0
**/


NormalSession::NormalSession(boost::asio::ip::tcp::socket socket, long id, NormalListener *listener) : iSession(id,
        listener) {
    MSP_LOG_ENTER;
    ws_ = new boost::beast::websocket::stream<boost::asio::ip::tcp::socket>(std::move(socket));
    strand_ = new boost::asio::strand<boost::asio::io_context::executor_type>(ws_->get_executor());
    MSP_LOG_EXIT;
}

NormalSession::~NormalSession() {
    MSP_LOG_ENTER;
    MSP_LOG_EXIT;
}

void NormalSession::close()
{
    MSP_LOG_ENTER;
    if (!isClosed()) {
        ws_->close(boost::beast::websocket::close_code::normal);
    }
    MSP_LOG_EXIT;
}

void NormalSession::run() {
    MSP_LOG_INFO << "NormalSession run";
    auto sp = shared_from_this();
    boost::beast::http::async_read(ws_->next_layer(), *buffer_, *req_, boost::asio::bind_executor(*strand_,
            [&, sp](boost::beast::error_code ec, std::size_t bytes_transferred) {
                MSP_LOG_INFO << "NormalSession async_read";
                std::string msg(boost::beast::buffers_to_string(buffer_->data()));
                if (ec) {
                    MSP_LOG_ERROR << "NormalSession http async_read failed, ec = " << ec << ", msg = " << ec.message();
                    return;
                }
                if (!boost::beast::websocket::is_upgrade(*req_)) {
                    MSP_LOG_ERROR
                        << "NormalSession request is not upgraded to websocket request";
                    return;
                }
                buffer_->consume(buffer_->size());
                ws_->async_accept(*req_, boost::asio::bind_executor(*strand_, [&, sp](boost::system::error_code ec1) {
                    MSP_LOG_INFO << "NormalSession async_accept";
                    if (ec1) {
                        MSP_LOG_ERROR << "NormalSession acceptor async accept failed, ec = " << ec1 << ", msg = "
                                    << ec1.message();
                        return;
                    }
                    process();
                }));
            }));
}


