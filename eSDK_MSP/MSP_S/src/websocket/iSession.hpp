//
// Created by p00451414 on 2019/5/14.
//

#ifndef ESDK_MSP_ISESSION_H
#define ESDK_MSP_ISESSION_H
#pragma once

#include "websocketStdafx.h"
#include <iostream>
#include <atomic>

#include "MsgDispatcher.h"
#include <deque>
#include <chrono>
#include <utility>
#include <boost/asio/buffers_iterator.hpp>
#include <boost/asio/steady_timer.hpp>
#include <boost/algorithm/string.hpp>
#include <boost/beast/http.hpp>
#include <boost/locale.hpp>
#include "logsrv.h"
#include "CrashDumper.h"
#include "WsManager.h"
#include "iListener.h"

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
        writing = false;
        writeClosed = false;
        iPacketCount = 0;
        MSP_LOG_INFO << "iSession id " << id;
    }

    ~iSession() {
        MSP_LOG_INFO << "iSession Destroy id " << id;
        closeTransportQuietly();
        if (listener_ != nullptr) {
            listener_->resetSingleId(id);
        }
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
    std::atomic<long> iPacketCount;//正在发送的帧数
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
        // V1121.09: 原子化，保证 close 在多线程下幂等（P2-8）
        bool expected = false;
        return !iCloseFlag.compare_exchange_strong(expected, true);
    }

    int getWillSendPacketsCount() {
        return iPacketCount.load();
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
        auto sp = shared_from_this();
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
        // V1121.09: 改为异步排队写，并带写超时保护，避免死连接阻塞调用线程（P0-1）
        enqueueWrite(msg, "Session send");
	}

	void sendBuf(void* msg, int length, bool popMediaData = true, std::shared_ptr<void> keepAlive = nullptr) {
		auto sp = shared_from_this();
        iPacketCount++;
		ws_->binary(true);
        ws_->auto_fragment(false);
		ws_->async_write(boost::asio::buffer(msg, length),
			boost::asio::bind_executor(*strand_, [&, sp, keepAlive, popMediaData](boost::system::error_code ec,
				std::size_t bytes_transferred1) {
					boost::ignore_unused(bytes_transferred1);
                    if (popMediaData) {
                        MspServiceMedia::popMediaDataDequeFront();
                    }
                    iPacketCount--;
					if (ec) {
						MSP_LOG_ERROR << "async_write failed, ec = " << ec << ", msg = " << ec.message()
							<< ", id = " << id;
                    }
				}));
	}
	
    void close(std::string& msg) {
        MSP_LOG_INFO << "Session close, id = " << id;
        auto sp = shared_from_this();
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

    void boradcastMsgToSelf(std::string strMsg) {
        std::string response = "";
        WriteLock write(transportMutex);
        MSP_LOG_INFO << "Session(" << id << ") boradcastMsgToSelf msg: " << strMsg;
        if (msgDispatcher) {
            msgDispatcher->dispatchMsg(strMsg, response);
        }
    }

protected:
    // V1121.09: 串行异步写队列 + 超时强关，保证同一时刻只有一个 async_write(P0-1)
    void enqueueWrite(const std::string& msg, const char* tag) {
        if (ws_ == NULL) {
            return;
        }
        std::string tagStr = (tag == NULL ? std::string("send") : std::string(tag));
        WriteLock sendLock(sendMutex);
        if (writeClosed) {
            MSP_LOG_INFO << tagStr << " skipped, session already closed, id = " << id;
            return;
        }
        writeQueue.push_back(std::make_pair(msg, tagStr));
        if (writing) {
            return;
        }
        writing = true;
        startNextWriteLocked();
    }

    void startNextWriteLocked() {
        // 调用者必须已持有 sendMutex
        if (writeQueue.empty()) {
            writing = false;
            return;
        }
        auto sp = shared_from_this();
        std::shared_ptr<std::string> buf = std::make_shared<std::string>(writeQueue.front().first);
        std::shared_ptr<std::string> tag = std::make_shared<std::string>(writeQueue.front().second);
        // Boost 1.68 的 steady_timer 只提供 io_context& 构造，这里从 strand 取回 io_context
        std::shared_ptr<boost::asio::steady_timer> timer =
                std::make_shared<boost::asio::steady_timer>(
                        static_cast<boost::asio::io_context&>(strand_->context()));
        timer->expires_after(std::chrono::seconds(kWriteTimeoutSeconds));
        timer->async_wait(boost::asio::bind_executor(*strand_,
                [&, sp, timer, tag](const boost::system::error_code& tec) {
                    if (tec == boost::asio::error::operation_aborted) {
                        return;
                    }
                    MSP_LOG_ERROR << *tag << " timeout(" << kWriteTimeoutSeconds
                            << "s), force close socket, id = " << id;
                    sp->abortWrite();
                }));
        ws_->async_write(boost::asio::buffer(*buf), boost::asio::bind_executor(*strand_,
                [&, sp, buf, timer, tag](boost::system::error_code ec, std::size_t bytes) {
                    boost::ignore_unused(bytes);
                    boost::system::error_code ignored;
                    timer->cancel(ignored);
                    {
                        WriteLock sendLock(sp->sendMutex);
                        if (!sp->writeQueue.empty()) {
                            sp->writeQueue.pop_front();
                        }
                        sp->writing = false;
                    }
                    if (ec) {
                        MSP_LOG_ERROR << *tag << " failed, ec = " << ec << ", msg = " << ec.message()
                                << ", id = " << id;
                        sp->abortWrite();
                        return;
                    }
                    WriteLock sendLock(sp->sendMutex);
                    if (!sp->writeClosed && !sp->writeQueue.empty()) {
                        sp->writing = true;
                        sp->startNextWriteLocked();
                    }
                }));
    }

    void abortWrite() {
        WriteLock sendLock(sendMutex);
        if (writeClosed) {
            return;
        }
        writeClosed = true;
        writeQueue.clear();
        writing = false;
        closeTransportQuietly();
    }

    void closeTransportQuietly() {
        if (ws_ == NULL) {
            return;
        }
        boost::system::error_code ec;
        ws_->next_layer().lowest_layer().close(ec);
        if (ec) {
            MSP_LOG_ERROR << "close transport failed, ec = " << ec << ", id = " << id;
        }
    }

protected:
    void process() {
        auto sp = shared_from_this();

        ws_->async_read(*buffer_, boost::asio::bind_executor(*strand_, [&, sp](boost::system::error_code ec,
                                                                               std::size_t bytes_transferred) {
            boost::ignore_unused(bytes_transferred);
            if (ec) {
                MSP_LOG_ERROR << "Session(" << id << ") async read failed, ec = " << ec << ", msg = " << ec.message();
                return;
            }
            if (ec == boost::beast::websocket::error::closed) {
                MSP_LOG_ERROR << "Session(" << id << ") async read websocket::error::closed, ec = " << ec << ", msg = " << ec.message();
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
                MSP_LOG_ERROR << "Session(" << id << ") receive null msg.";

            } else {
                WriteLock lock(statusMutex);
                switch (status) {
                    case UNINITIALIZED: {
                        if (boost::equals(msg, "From MSP_D")) {
                            MSP_LOG_INFO << "Session(" << id << ") receive From MSP_D";
                            status = DAEMON;
                        }  else if (msg == "Close MSP_S Now") {
                            WsManager::getInstance()->boradcastMsgToSelf("{\"description\":\"msp_clean_channel\", \"cmd\": 65550}");
                            MSP_LOG_INFO << "KILL MSP_S.exe now. ";
                            WinExec("taskkill /F /T /IM MSP_S.exe", SW_HIDE);
                        } else if (msg == "end_this_link_MSP_S"){
                            WsManager::getInstance()->boradcastMsgToSelf("{\"description\":\"end_this_link_MSP_S\", \"cmd\": 131083}");
                            MSP_LOG_INFO << "end_this_link_MSP_S now. ";
                        }else if (boost::equals(msg, "Login")) {
                            MSP_LOG_INFO << "Session(" << id << ") receive Login Msg";
                            std::string loginResultMsg;
                            if (listener_->updateSingleId(id, false)) {
                                //初始化
                                status = BUSINESS;
                                MSP_LOG_INFO << "Session(" << id << ") initialize multi-buffer, dispatcher and thread pool, id:" << id;
                                msgDispatcher = new MsgDispatcher(id);
                                loginResultMsg = "LoginSuccessful";
                            } else {
                                MSP_LOG_ERROR << "Session(" << id << ") there already exists a business session, id = " << id;
                                loginResultMsg = "LoginFailed";
                            }
                            auto sp = shared_from_this();
                            std::shared_ptr<std::string> buf(std::make_shared<std::string>(loginResultMsg));
                            WriteLock sendLock(sendMutex);
                            ws_->async_write(boost::asio::buffer(*buf),
                                    boost::asio::bind_executor(*strand_, [&, sp, buf](boost::system::error_code ec,
                                                                                      std::size_t bytes_transferred1) {
                                        boost::ignore_unused(bytes_transferred1);
                                        if (ec) {
                                            MSP_LOG_ERROR << "Session(" << id << ") write failed, ec = " << ec << ", msg = " << ec.message()
                                                        << ", id = " << id;
                                        }
                                    }));
                        } else if (boost::equals(msg, "ForceLogin")) {
                            //强顶
                            status = BUSINESS;
                            MSP_LOG_INFO << "Session(" << id << ") receive ForceLogin Msg";

                            //初始化
                            listener_->updateSingleId(id, true);
                            MSP_LOG_INFO << "Session(" << id << ") initialize multi-buffer, id:" << id;
                            msgDispatcher = new MsgDispatcher(id);
                            std::string loginResultMsg = "LoginSuccessful";
                            auto sp = shared_from_this();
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
                            MSP_LOG_ERROR << "Session(" << id << ") session is uninitialized, will ignore this msg" << ",id = " << id << ",msg = " << msg;
                            std::string downgradeMsg = "this session has been downgraded, cannot make any process";
                            auto sp = shared_from_this();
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
                            return;
                        }
                        break;

                    }
                    case BUSINESS: {

                        WriteLock write(transportMutex);
                        std::string response = "";
                        auto errorLog = [&]() {
                            MSP_LOG_ERROR << "Session(" << id << ") Dispatch occurs error";
                        };
                        auto dispatch = [&]() {
                            __try{
                                    return msgDispatcher->dispatchMsg(msg, response);
                            }
                            __except(MSPCatchDllFilter(GetExceptionInformation()))
                            {
                                errorLog();
                                return false;
                            }

                        };
                        auto flag=dispatch();
                        // V1121.09(P1-4): 记录最近一次业务消息分发时间，供定时器冻结/心跳检测
                        g_lastBusinessDispatchMs.store((long long)GetTickCount64());
                        if (flag) {
                            // V1121.09: 响应改为异步排队写，避免分发线程被同步写阻塞（P0-1）
                            std::string utf8_response = boost::locale::conv::to_utf<char>(response, "UTF-8");
                            enqueueWrite(utf8_response, "Session response");
                        } else {
                            MSP_LOG_ERROR << "Session(" << id << ") receive illegal msg ";
                        }
                        break;
                    }

                    case DAEMON:
                    {
                        break;
                    }
                    default: 
                        break;
                }
            }
            process();
        }));
    }


	

public:
    const long id;
    static const int kWriteTimeoutSeconds = 5;   // 单次写超时时间（秒）
protected:
    iListener *listener_;
    std::atomic<bool> iCloseFlag;

private:
    SessionStatus status;
    Mutex sendMutex;
    Mutex statusMutex;
    Mutex transportMutex;
    bool writing;                                   // 是否有 async_write 正在执行
    bool writeClosed;                               // 传输是否已因超时/错误关闭
    std::deque<std::pair<std::string, std::string> > writeQueue;  // 待发送队列<消息,日志标记>
};


#endif //ESDK_MSP_ISESSION_H
