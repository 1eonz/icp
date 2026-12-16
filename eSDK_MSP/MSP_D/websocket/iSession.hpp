//
// Created by p00451414 on 2019/6/20.
//

#ifndef ESDK_MSP_ISESSION_HPP
#define ESDK_MSP_ISESSION_HPP

#pragma once

#include "MspDStdafx.h"
#include "websocketStdafx.h"
#include <iostream>
#include "wsService_d.h"
#include <boost/beast/http.hpp>
#include "MsgDispatcher.h"
#include <atomic>
#include "WsManager.h"

extern bool connectMspFlag;
extern bool isCertExpired;
extern std::atomic_int CONNECTION_NUM;
extern HWND hwnd;
extern char *g_pMspVersion;
extern std::atomic_int g_iAtomic_checktime_count;

template<typename T>
class iSession : public std::enable_shared_from_this<iSession<T>> {

public:
    iSession(long id) : id(id) {
		LOG_INF << "iSession() entry, id = " << id;
        CONNECTION_NUM.operator++();
        PostMessage(hwnd, UM_CHECK_CONNECTION, (WPARAM) nullptr, (LPARAM) nullptr);
        ws_ = NULL;
        strand_ = NULL;
        buffer_ = new boost::beast::multi_buffer();
        req_ = new boost::beast::websocket::request_type();
        msgDispatcher = new MsgDispatcher(id);
    }

    ~iSession() {
		LOG_INF << "~iSession() entry, id = " << id;
        CONNECTION_NUM.operator--();
        PostMessage(hwnd, UM_CHECK_CONNECTION, (WPARAM) nullptr, (LPARAM) nullptr);
        delete buffer_;
        buffer_ = NULL;
        delete strand_;
        strand_ = NULL;
        delete ws_;
        ws_ = NULL;
        delete msgDispatcher;
        msgDispatcher = NULL;
    }


	void send(const std::string& msg) {
		LOG_INF << "Session send, id = " << id;
		boost::system::error_code ec1;
		WriteLock sendLock(sendMutex);
		ws_->write(boost::asio::buffer(msg), ec1);
		if (ec1) {
			LOG_ERR << "syncwrite failed, ec = " << ec1 << ", msg = " << ec1.message()
				<< ", id = " << id;
			return;
		}
	}

protected:
    boost::beast::websocket::stream<T> *ws_ = NULL;
    boost::asio::strand<boost::asio::io_context::executor_type> *strand_ = NULL;
    boost::beast::multi_buffer *buffer_ = NULL;
    boost::beast::websocket::request_type *req_ = NULL;
    MsgDispatcher *msgDispatcher = nullptr;

public:
    void virtual run() = 0;
	void virtual closeMsps() = 0;
protected:
    void process() {
        LOG_INF << "iSession(" << id << ") process";
        auto sp = shared_from_this();
        static auto taskCheckment = monitorServiceStatus();

        Sleep(1000);
		LOG_INF << "iSession(" << id << ") will send to web message";
        for (int i = 0; i < 3; i++) {
            connectToMSP();
            if (connectMspFlag) {
                break;
            }
            Sleep(500);
        }

		LOG_INF << "iSession(" << id << ") connectToMSP success";
        Json::Value jsonMsg;
        jsonMsg["msgType"] = Json::Value("MspServiceStartUp");
        jsonMsg["version"] = Json::Value(std::string(g_pMspVersion));
        jsonMsg["expired"] = Json::Value(isCertExpired);
		jsonMsg["rsp"] = Json::Value("196608");

		try {
			std::shared_ptr<std::string> buf(std::make_shared<std::string>(jsonMsg.toStyledString()));
			LOG_INF << "iSession(" << id << ") start send to web message:" << jsonMsg.toStyledString();
			WriteLock sendLock(sendMutex);
			ws_->async_write(boost::asio::buffer(*buf),
			boost::asio::bind_executor(*strand_, [&, sp, buf](boost::system::error_code ec1,
			std::size_t bytes_transferred1) {
				boost::ignore_unused(bytes_transferred1);
				if (ec1) {
					LOG_ERR << "iSession(" << id << ") async write failed, ec = " << ec1 << ", msg = "
						<< ec1.message();
					return;
				}
				// Clear the buffer
				buffer_->consume(buffer_->size());
				task();
				LOG_INF << "iSession(" << id << ") msp_d handle recvMsg thread stop.";
			}));
		}
		catch (...) {
			MSP_LOG_ERROR << "iSession(" << id << ") process excepton!";
			WsManager::getInstance()->closeMsps(id);
			WsManager::getInstance()->DeleteSession(id);
			g_iAtomic_checktime_count = 16;
		}
    }


    void virtual connectToMSP() = 0;

private:
    void task() {
		    auto sp = shared_from_this();
			try {
				ws_->async_read(*buffer_, boost::asio::bind_executor(*strand_, [&, sp](boost::system::error_code ec,
					std::size_t bytes_transferred) {
					boost::ignore_unused(bytes_transferred);

					if (ec) {
						LOG_ERR << "iSession(" << id << ") async read failed, ec = " << ec << ", msg = " << ec.message();
						WsManager::getInstance()->closeMsps(id);
						WsManager::getInstance()->DeleteSession(id);
						g_iAtomic_checktime_count = 16;
						return;
					}
					if (ec == boost::beast::websocket::error::closed) {
						LOG_ERR << "iSession(" << id << ") boost::beast::websocket::error::closed ";
						WsManager::getInstance()->closeMsps(id);
						WsManager::getInstance()->DeleteSession(id);
						g_iAtomic_checktime_count = 16;
						return;
					}
					std::string msg(boost::beast::buffers_to_string(buffer_->data()));
					buffer_->consume(buffer_->size());

					LOG_INF << "iSession(" << id << ") receive non-empty msg " << msg;
					boost::shared_ptr<std::string> shpSt = boost::make_shared<std::string>(std::move(msg));
					auto data = *shpSt;
					std::string response = "";
					if (msgDispatcher->dispatchMsg(data, response)) {
						std::shared_ptr<std::string> buf(std::make_shared<std::string>(response));
						WriteLock sendLock(sendMutex);
						ws_->async_write(boost::asio::buffer(*buf),
							boost::asio::bind_executor(*strand_, [&, sp, buf](boost::system::error_code ec1,
								std::size_t bytes_transferred1) {
							boost::ignore_unused(bytes_transferred1);
							if (ec1) {
								LOG_ERR << "iSession(" << id << ") async write failed, ec = " << ec1 << ", msg = "
									<< ec1.message();
								WsManager::getInstance()->closeMsps(id);
								WsManager::getInstance()->DeleteSession(id);
								g_iAtomic_checktime_count = 16;
								return;
							}
						}));
					}
					else {
						LOG_ERR << "iSession(" << id << ") receive illegal msg ";
					}
					task();
				}));
			}
			catch (...) {
				WsManager::getInstance()->closeMsps(id);
				WsManager::getInstance()->DeleteSession(id);
				g_iAtomic_checktime_count = 16;
				MSP_LOG_ERROR << "iSession(" << id << ") task excepton!";
			}
    }
public:
	const long id;
	Mutex sendMutex;
};

#endif //ESDK_MSP_ISESSION_HPP
