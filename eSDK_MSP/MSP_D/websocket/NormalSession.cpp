//
// Created by p00451414 on 2019/6/20.
//

#include "NormalSession.h"
#include <boost/beast/core.hpp>
#include <boost/beast/websocket.hpp>
#include <boost/asio/connect.hpp>
#include <boost/asio/ip/tcp.hpp>
#include <boost/asio/spawn.hpp>
#include "NormalListener.h"

SYSTEMTIME g_lastTime = { 0 };

static SYSTEMTIME GetSystemTime() {
	SYSTEMTIME st;

	// 获取本地时间（根据您的时区设置）
	GetLocalTime(&st);

	return st;
}

void do_client_session(std::string const& host, std::string const& port, std::string const& text,
    boost::asio::io_context& ioc, boost::asio::yield_context yield) {
    boost::system::error_code ec;

    // These objects perform our I/O
    boost::asio::ip::tcp::resolver resolver{ ioc };
    boost::beast::websocket::stream<boost::asio::ip::tcp::socket> ws{ ioc };

    auto const results = resolver.async_resolve(host, port, yield[ec]);

    if (ec) {
        LOG_ERR << "async_resolve error" << ec.message();
        return;
    }
    LOG_INF << "async_resolve done";
    boost::asio::async_connect(ws.next_layer(), results.begin(), results.end(), yield[ec]);
    if (ec) {
        LOG_ERR << "async_connect error" << ec.message();
        return;
    }
    LOG_INF << "async_connect done";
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

NormalSession::NormalSession(boost::asio::ip::tcp::socket socket, long id) : iSession(id) {
    LOG_ENTER;
    ws_ = new boost::beast::websocket::stream<boost::asio::ip::tcp::socket>(std::move(socket));
    strand_ = new boost::asio::strand<boost::asio::io_context::executor_type>(ws_->get_executor());
    LOG_EXIT;
}

NormalSession::~NormalSession() {
    LOG_ENTER;

    LOG_EXIT;
}

void NormalSession::run() {
    LOG_INF << "NormalSessippon run";
    try {
        auto sp = shared_from_this();
        boost::beast::http::async_read(ws_->next_layer(), *buffer_, *req_, boost::asio::bind_executor(*strand_,
            [&, sp](boost::beast::error_code ec, std::size_t bytes_transferred) {
                LOG_INF << "NormalSession async_read";
                std::string msg(boost::beast::buffers_to_string(buffer_->data()));
                if (ec) {
                    LOG_ERR << "NormalSession http async_read failed, ec = " << ec << ", msg = " << ec.message();
                    return;
                }
                if (!boost::beast::websocket::is_upgrade(*req_)) {
                    LOG_ERR
                        << "NormalSession request is not upgraded to websocket request";
                    return;
                }
                buffer_->consume(buffer_->size());
                ws_->async_accept(*req_, boost::asio::bind_executor(*strand_, [&, sp](boost::system::error_code ec) {
                    LOG_INF << "NormalSession async_accept";
                    if (ec) {
                        LOG_ERR << "acceptor async accept failed, ec = " << ec << ", msg = " << ec.message();
                        return;
                    }

                    process();
                    }));
            }));
    }
    catch (...) {
        LOG_ERR << "NormalSession::run exception";
    }

}

void NormalSession::sendOnceMsgtoMsp2(std::string str)
{
    if(str == "Close MSP_S Now") {
        SYSTEMTIME tmpTime = GetSystemTime();
        int lastSec = g_lastTime.wMinute * 60 + g_lastTime.wSecond;
        int curSec = tmpTime.wMinute * 60 + tmpTime.wSecond;
        int diffSec = curSec > lastSec ? curSec - lastSec : lastSec -curSec;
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
            } else {
                LOG_INF << "[" << __FUNCTION__ << "] exe taskkill /F /IM MSP_S.exe success !";
            }
            g_lastTime = GetSystemTime();
            return;
        }
        g_lastTime = GetSystemTime();
    }

    LOG_INF << "[" << __FUNCTION__ << "] send msg to msp_s, content: " << str;
    boost::asio::io_context ioc;
    boost::asio::spawn(ioc, std::bind(
        &do_client_session,
        std::string("127.0.0.1"),
        std::string("17802"),
        str,
        std::ref(ioc),
        std::placeholders::_1));
    ioc.run();
}

void NormalSession::connectToMSP() {
    sendOnceMsgtoMsp2(std::string("From MSP_D"));
}

void NormalSession::closeMsps() {
    LOG_INF << "[" << __FUNCTION__ << "] closeMsps entry";
    LOG_INF << "id : " << id <<",total: " << iListener::total;
    if (id == iListener::total) {
        sendOnceMsgtoMsp2("Close MSP_S Now");
        connectMspFlag = false;
    }
}

void NormalSession::close()
{
    if (ws_ != nullptr){
        ws_->close(boost::beast::websocket::close_code::normal);
    }
}