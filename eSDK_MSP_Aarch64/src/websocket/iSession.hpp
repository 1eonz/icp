//
// Created by p00451414 on 2019/5/14.
//

#ifndef ESDK_MSP_ISESSION_H
#define ESDK_MSP_ISESSION_H
#pragma once

#include "AppContext.h"
#include "websocketStdafx.h"
#include <iostream>

#include "MsgDispatcher.h"
#include <boost/asio/buffers_iterator.hpp>
#include <boost/algorithm/string.hpp>
#include <boost/beast/http.hpp>
#include "logsrv.h"
#include "WsManager.h"
#include "iListener.h"

extern char *g_pMspVersion;
enum SessionStatus {
    UNINITIALIZED,
    DAEMON,
    BUSINESS
};

template<typename T>
class iSession : public std::enable_shared_from_this<iSession<T>> {

public:
    iSession(long id, iListener *listener, int type = 0) : id(id), listener_(listener), sessionType(type), iCloseFlag(false) {
        status = UNINITIALIZED;
        ws_ = NULL;
        strand_ = NULL;
        buffer_ = new boost::beast::multi_buffer();
        req_ = new boost::beast::websocket::request_type();
        iCloseFlag = false;
        iPacketCount = 0;
        MSP_LOG_INFO << "iSession id " << id;
    }

    ~iSession() {
        MSP_LOG_INFO << "iSession Destroy id " << id;
        listener_->resetSingleId(id);
        WsManager::getInstance()->DeleteSession(id);
        listener_ = nullptr;
        delete buffer_;
        buffer_ = NULL;
        delete strand_;
        strand_ = NULL;
        delete ws_;
        ws_ = NULL;
        delete msgDispatcher;
        msgDispatcher = NULL;
    }

protected:
    boost::beast::websocket::stream<T> *ws_ = NULL;
    boost::asio::strand<boost::asio::io_context::executor_type> *strand_ = NULL;
    boost::beast::multi_buffer *buffer_ = NULL;

    boost::beast::websocket::request_type *req_ = NULL;
    MsgDispatcher *msgDispatcher = nullptr;
    int sessionType;//0:业务session 1:yuv视频流传送session
    long iPacketCount;//正在发送的帧数
public:
    void virtual run() = 0;
    void virtual close() = 0;
    MsgDispatcher* getMsgDispatcher() {
        return msgDispatcher;
    };

    int getSessionType()
    {
        return sessionType;
    }

    bool isClosed(){
        if (false == iCloseFlag) {
            iCloseFlag = true;
            return false;
        }
        return true;
    }

    int getWillSendPacketsCount() {
        return iPacketCount;
    }

    void downgrade() {
        MSP_LOG_INFO << "downgrade id = " << id;
        {
            WriteLock lock(statusMutex);
            status = UNINITIALIZED;
        }

        //降级去初始化
        delete msgDispatcher;
        msgDispatcher = NULL;


        std::string downgradeMsg = "this session has been downgraded";
        auto sp = this->shared_from_this();
        std::shared_ptr<std::string> buf(std::make_shared<std::string>(downgradeMsg));
        WriteLock sendLock(sendMutex);
        ws_->async_write(boost::asio::buffer(*buf),
                boost::asio::bind_executor(*strand_, [&, sp, buf](boost::system::error_code ec,
                    std::size_t bytes_transferred1) {
                    boost::ignore_unused(bytes_transferred1);
                    if (ec) {
                        MSP_LOG_ERROR << "write failed, ec = " << ec << ", msg = " << ec.message()
                                    << ", id = " << id;
                    }
                }));
    }

	void send(const std::string& msg) {
		MSP_LOG_INFO << "Session send, id = " << id;
        boost::system::error_code ec1;
        WriteLock sendLock(sendMutex);
        ws_->write(boost::asio::buffer(msg), ec1);
        if (ec1) {
		        MSP_LOG_ERROR << "syncwrite failed, ec = " << ec1 << ", msg = " << ec1.message()
			        << ", id = " << id;
            return;
        }
	}

	void sendBuf(void* msg,int length) {
		auto sp = this->shared_from_this();
        iPacketCount++;
		ws_->binary(true);
        ws_->auto_fragment(false);
        //ws_->write(boost::asio::buffer(msg, length));
		ws_->async_write(boost::asio::buffer(msg, length),
			boost::asio::bind_executor(*strand_, [&, sp](boost::system::error_code ec,
				std::size_t bytes_transferred1) {
					boost::ignore_unused(bytes_transferred1);
                    MspServiceMedia::popMediaDataDequeFront();
                    iPacketCount--;
					if (ec) {
						MSP_LOG_ERROR << "async_write failed, ec = " << ec << ", msg = " << ec.message()
							<< ", id = " << id;
                    }
				}));
	}

    void close(std::string& msg) {
        MSP_LOG_INFO << "Session close, id = " << id;
        auto sp = this->shared_from_this();
        std::shared_ptr<std::string> buf(std::make_shared<std::string>(msg));
        WriteLock sendLock(sendMutex);
        ws_->async_write(boost::asio::buffer(*buf),
            boost::asio::bind_executor(*strand_, [&, sp, buf](boost::system::error_code ec,
                std::size_t bytes_transferred1) {
                    boost::ignore_unused(bytes_transferred1);
                    if (ec) {
                        MSP_LOG_ERROR << "write failed, ec = " << ec << ", msg = " << ec.message() << ", id = " << id;
                    }
                    boost::beast::websocket::close_reason cr{};
                    ws_->async_close(cr, boost::asio::bind_executor(*strand_,
                        [&, sp](boost::system::error_code ec1,
                            std::size_t bytes_transferred1) {
                            if (ec1) {
                                MSP_LOG_ERROR << "close failed, ec = " << ec1 << ", msg = "
                                    << ec1.message() << ", id =" << id;
                            }
                        }));
                }));
    }
    Mutex& getSendMutex(){return sendMutex;}
protected:
    void process() {
        auto sp = this->shared_from_this();

        ws_->async_read(*buffer_, boost::asio::bind_executor(*strand_, [&, sp](boost::system::error_code ec,
                                                                               std::size_t bytes_transferred) {
            boost::ignore_unused(bytes_transferred);
            if (ec) {
                MSP_LOG_ERROR << "async read failed, ec = " << ec << ", msg = " << ec.message();
                return;
            }
            if (ec == boost::beast::websocket::error::closed) {
                MSP_LOG_ERROR << "async read websocket::error::closed, ec = " << ec << ", msg = " << ec.message();
                return;
            }
            {
                WriteLock lock(statusMutex);
                if (!listener_->checkSingleId(id)) {
                    status = UNINITIALIZED;
                }
            }
            std::string msg(boost::beast::buffers_to_string(buffer_->data()));
            buffer_->consume(buffer_->size());
            if (msg.empty() || boost::equals(msg, "null") || boost::equals(msg, "undefined")) {
                MSP_LOG_ERROR << "receive null msg ";

            } else {
                WriteLock lock(statusMutex);
                switch (status) {
                    case UNINITIALIZED: {
                        if (boost::equals(msg, "From MSP_D")) {
                            MSP_LOG_INFO << "receive from MSP_D";
                            status = DAEMON;
                            Json::Value jsonMsg;
                            jsonMsg["msgType"] = Json::Value("MspServiceStartUp");
                            jsonMsg["version"] = Json::Value(std::string(g_pMspVersion));
                            jsonMsg["expired"] = Json::Value(AppContext_T.GetSslEnableFlag());
                            std::shared_ptr<std::string> buf(std::make_shared<std::string>(jsonMsg.toStyledString()));
                            ws_->async_write(boost::asio::buffer(*buf),
                                boost::asio::bind_executor(*strand_, [&, sp, buf](boost::system::error_code ec,
                                    std::size_t bytes_transferred1) {
                                        boost::ignore_unused(bytes_transferred1);
                                        if (ec) {
                                            MSP_LOG_ERROR << "write failed, ec = " << ec << ", msg = " << ec.message()
                                                << ", id = " << id;
                                        }
                                    }));
                        } else if (boost::equals(msg, "Login")) {
                            MSP_LOG_INFO << "receive Login Msg";
                            std::string loginResultMsg;
                            if (listener_->updateSingleId(id, false)) {

                                //初始化
                                status = BUSINESS;
                                MSP_LOG_INFO << "initialize multi-buffer, dispatcher and thread pool, id:" << id;
                                msgDispatcher = new MsgDispatcher(id);
                                loginResultMsg = "LoginSuccessful";
                            } else {
                                MSP_LOG_ERROR << "there already exists a business session, id = " << id;
                                loginResultMsg = "LoginFailed";
                            }
                            auto sp = this->shared_from_this();
                            std::shared_ptr<std::string> buf(std::make_shared<std::string>(loginResultMsg));
                            WriteLock sendLock(sendMutex);
                            ws_->async_write(boost::asio::buffer(*buf),
                                    boost::asio::bind_executor(*strand_, [&, sp, buf](boost::system::error_code ec,
                                                                                      std::size_t bytes_transferred1) {
                                        boost::ignore_unused(bytes_transferred1);
                                        if (ec) {
                                            MSP_LOG_ERROR << "write failed, ec = " << ec << ", msg = " << ec.message()
                                                        << ", id = " << id;
                                        }
                                    }));
                        } else if (boost::equals(msg, "ForceLogin")) {
                            //强顶
                            status = BUSINESS;
                            MSP_LOG_INFO << "receive Login Msg";

                            //初始化
                            listener_->updateSingleId(id, true);
                            MSP_LOG_INFO << "initialize multi-buffer, id:" << id;
                            msgDispatcher = new MsgDispatcher(id);
                            std::string loginResultMsg = "LoginSuccessful";
                            auto sp = this->shared_from_this();
                            std::shared_ptr<std::string> buf(std::make_shared<std::string>(loginResultMsg));
                            WriteLock sendLock(sendMutex);
                            ws_->async_write(boost::asio::buffer(*buf),
                                    boost::asio::bind_executor(*strand_, [&, sp, buf](boost::system::error_code ec,
                                                                                      std::size_t bytes_transferred1) {
                                        boost::ignore_unused(bytes_transferred1);
                                        if (ec) {
                                            MSP_LOG_ERROR << "write failed, ec = " << ec << ", msg = " << ec.message()
                                                        << ", id = " << id;
                                        }
                                    }));
                        } else {
                            MSP_LOG_ERROR << "session is uninitialized, will ignore this msg" << ",id = " << id;
                            std::string downgradeMsg = "this session has been downgraded, cannot make any process";
                            auto sp = this->shared_from_this();
                            std::shared_ptr<std::string> buf(std::make_shared<std::string>(downgradeMsg));
                            WriteLock sendLock(sendMutex);
                            ws_->async_write(boost::asio::buffer(*buf),
                                    boost::asio::bind_executor(*strand_, [&, sp, buf](boost::system::error_code ec,
                                                                                      std::size_t bytes_transferred1) {
                                        boost::ignore_unused(bytes_transferred1);
                                        if (ec) {
                                            MSP_LOG_ERROR << "write failed, ec = " << ec << ", msg = " << ec.message()
                                                        << ", id = " << id;
                                        }
                                    }));
                        }
                        break;

                    }
                    case BUSINESS: {

                        WriteLock write(transportMutex);
                        std::string response = "";
                        auto errorLog = [&]() {
                            MSP_LOG_ERROR << "Dispatch occurs error";
                        };
                        auto dispatch = [&]() {
                            try{
                                return msgDispatcher->dispatchMsg(msg, response);
                            }
                            catch(...)
                            {
                                errorLog();
                                return false;
                            }
                        };
                        auto flag=dispatch();
                        if (flag) {
                            boost::system::error_code ec1;
                            WriteLock sendLock(sendMutex);
                            ws_->write(boost::asio::buffer(response), ec1);
                            if (ec1) {
                                MSP_LOG_ERROR << "async write failed, ec = " << ec1
                                            << ", msg = "
                                            << ec1.message();
                                return;
                            }

                        } else {
                            MSP_LOG_ERROR << "receive illegal msg ";
                        }
                        break;
                    }

                    case DAEMON:
                    default: {
                    }
                        break;
                }
            }
            process();
        }));
    }

public:
    const long id;
protected:
    iListener *listener_;
    bool iCloseFlag;

private:
    SessionStatus status;
    Mutex sendMutex;
    Mutex statusMutex;
    Mutex transportMutex;
};


#endif //ESDK_MSP_ISESSION_H
