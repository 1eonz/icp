//
// Created by p00451414 on 2019/6/20.
//

#include "SslSession.h"
#include "websocketStdafx.h"
#include <boost/beast/core.hpp>
#include <boost/beast/websocket.hpp>
#include <boost/beast/websocket/ssl.hpp>
#include <boost/asio/ip/tcp.hpp>
#include <boost/asio/spawn.hpp>
#include <boost/asio/connect.hpp>
#include <boost/asio/ssl/stream.hpp>
#include "SslListener.h"

extern SYSTEMTIME g_lastTime;

static SYSTEMTIME GetSystemTime() {
	SYSTEMTIME st;

	// 获取本地时间（根据您的时区设置）
	GetLocalTime(&st);

	return st;
}

void do_client_session(std::string const& host, std::string const& port, std::string const& text,
    boost::asio::io_context& ioc, boost::asio::ssl::context& ctx, boost::asio::yield_context yield) {
    boost::system::error_code ec;

    // These objects perform our I/O
    boost::asio::ip::tcp::resolver resolver{ ioc };
    boost::beast::websocket::stream<boost::asio::ssl::stream<boost::asio::ip::tcp::socket>> ws{ ioc, ctx };

    auto const results = resolver.async_resolve(host, port, yield[ec]);

    if (ec) {
        LOG_ERR << "async_resolve error" << ec.message();
        return;
    }
    LOG_INF << "async_resolve done";

    boost::asio::async_connect(ws.next_layer().next_layer(), results.begin(), results.end(), yield[ec]);
    if (ec) {
        LOG_ERR << "async_connect error" << ec.message();
        return;
    }
    LOG_INF << "async_connect done";
    ws.next_layer().async_handshake(boost::asio::ssl::stream_base::client, yield[ec]);
    if (ec) {
        LOG_ERR << "async_handshake error" << ec.message();
        return;
    }
    LOG_INF << "async_handshake done";

    ws.async_handshake(host, "/", yield[ec]);

    if (ec) {
        LOG_ERR << "async_handshake error" << ec.message();
        return;
    }
    LOG_INF << "async_handshake done";

    ws.async_write(boost::asio::buffer(std::string(text)), yield[ec]);

    if (ec) {
        LOG_ERR << "async_write error" << ec.message();
        return;
    }
    LOG_INF << "async_write done";


    ws.async_close(boost::beast::websocket::close_code::normal, yield[ec]);

    if (ec) {
        LOG_ERR << "async_close error" << ec.message();
        return;
    }
    LOG_INF << "async_close done";
    connectMspFlag = true;

}


SslSession::SslSession(boost::asio::ip::tcp::socket socket, boost::asio::ssl::context& ctx, long id) : iSession(id) {
    LOG_ENTER;
    socket_ = new boost::asio::ip::tcp::socket(std::move(socket));
    ws_ = new boost::beast::websocket::stream<boost::asio::ssl::stream<boost::asio::ip::tcp::socket& >>(*socket_, ctx);
    strand_ = new boost::asio::strand<boost::asio::io_context::executor_type>(ws_->get_executor());
    LOG_EXIT;
}


SslSession::~SslSession() {
    LOG_ENTER;
    delete socket_;
    socket_ = NULL;
    LOG_EXIT;
}

void SslSession::run() {
    LOG_INF << "SslSession run";
    auto sp = shared_from_this();
    ws_->next_layer().async_handshake(boost::asio::ssl::stream_base::server,
            boost::asio::bind_executor(*strand_,
                    [&, sp](boost::system::error_code ec) {
                        LOG_INF << "SslSession async_handshake";
                        if (ec) {
                            LOG_ERR
                                << "async_handshake failed, ec = " << ec
                                        << ", msg = " << ec.message();
                            return;
                        }

                        boost::beast::http::async_read(ws_->next_layer(), *buffer_, *req_,
                                boost::asio::bind_executor(*strand_,
                                        [&, sp](boost::beast::error_code ec1, std::size_t bytes_transferred) {
                                            LOG_INF << "SslSession async_read";
                                            std::string msg(boost::beast::buffers_to_string(buffer_->data()));
                                            if (ec1) {
                                                LOG_ERR << "SslSession http async_read failed, ec = " << ec1
                                                            << ", msg = " << ec1.message();
                                                return;
                                            }
                                            if (!boost::beast::websocket::is_upgrade(*req_)) {
                                                LOG_ERR
                                                    << "SslSession request is not upgraded to websocket request";
                                                return;
                                            }
                                            buffer_->consume(buffer_->size());
                                            ws_->async_accept(*req_,
                                                    boost::asio::bind_executor(
                                                            *strand_,
                                                            [&, sp](boost::system::error_code ec2) {
                                                                if (ec2) {
                                                                    LOG_ERR
                                                                        << "async_accept failed, ec = "
                                                                                << ec2 << ", msg = "
                                                                                << ec2.message();
                                                                    return;
                                                                }
                                                                process();
                                                            }));
                                        }));
                    }));
}

void SslSession::sendOnceMsgtoMsp2(std::string str)
{
    if(str == "Close MSP_S Now") {
        SYSTEMTIME tmpTime = GetSystemTime();
        int lastSec = g_lastTime.wMinute * 60 + g_lastTime.wSecond;
        int curSec = tmpTime.wMinute * 60 + tmpTime.wSecond;
        int diffSec = curSec > lastSec ? curSec - lastSec : lastSec - curSec;
        int iRet = 0;

        LOG_INF << "本地时间: "
            << tmpTime.wYear << "年"
            << tmpTime.wMonth << "月"
            << tmpTime.wDay << "日 "
            << tmpTime.wHour << ":"
            << tmpTime.wMinute << ":"
            << tmpTime.wSecond << "."
            << tmpTime.wMilliseconds;

        if ((g_lastTime.wMonth == tmpTime.wMonth) && (g_lastTime.wDay == tmpTime.wDay) && (g_lastTime.wHour == tmpTime.wHour) && (diffSec < 15)) {
            iRet = WinExec("taskkill /F /IM MSP_S.exe", SW_HIDE);
            if (iRet < 32) {
                iRet = WinExec("taskkill /F /IM MSP_S.exe", SW_HIDE);
                LOG_INF << "[" << __FUNCTION__ << "] exe taskkill /F /IM MSP_S.exe again !";
            }
            else {
                LOG_INF << "[" << __FUNCTION__ << "] exe taskkill /F /IM MSP_S.exe success !";
            }
            g_lastTime = GetSystemTime();
            return;
        }
        g_lastTime = GetSystemTime();
    }

    LOG_INF << "[" << __FUNCTION__ << "] send msg to msp_s, content: " << str;
    boost::asio::io_context ioc;
    boost::asio::ssl::context ctx{ boost::asio::ssl::context::sslv23_client };
    add_certificate_authority(ctx, "./cert/server.pem");
    boost::asio::spawn(ioc, std::bind(
        &do_client_session,
        std::string("127.0.0.1"),
        std::string("17802"),
        str,
        std::ref(ioc),
        std::ref(ctx),
        std::placeholders::_1));
    ioc.run();
}

void SslSession::connectToMSP() {
    sendOnceMsgtoMsp2(std::string("From MSP_D"));
}

void SslSession::closeMsps() {
    LOG_INF << "[" << __FUNCTION__ << "] closeMsps entry";
    LOG_INF << "id : " << id <<",total: " << iListener::total;
    if (id == iListener::total) {
        sendOnceMsgtoMsp2("Close MSP_S Now");
        connectMspFlag = false;
    }
}

void SslSession::close()
{
    if (socket_ != nullptr){
        socket_->close();
    }
}
