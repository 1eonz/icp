//
// Created by p00451414 on 2019/5/14.
//

#include "NormalSession.h"
#include "NormalListener.h"
#include "json/include/json.h"
extern char *g_pMspVersion;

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
                    Json::Value jsonMsg;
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
}


