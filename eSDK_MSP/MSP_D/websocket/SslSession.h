//
// Created by p00451414 on 2019/6/20.
//

#ifndef ESDK_MSP_SSLSESSION_H
#define ESDK_MSP_SSLSESSION_H
#pragma once

#include <memory>
#include <boost/asio/ip/tcp.hpp>
#include <boost/beast/core.hpp>
#include <boost/beast/websocket.hpp>
#include <boost/beast/websocket/ssl.hpp>


#include "iSession.hpp"

class SslListener;

class SslSession : public iSession<boost::asio::ssl::stream<boost::asio::ip::tcp::socket &>> {
public:
    SslSession(boost::asio::ip::tcp::socket, boost::asio::ssl::context &, long);

    ~SslSession(void);
public:
    void run();
    void closeMsps();
    void close();

protected:
    void connectToMSP();
    void sendOnceMsgtoMsp2(std::string str);
private:
    boost::asio::ip::tcp::socket *socket_;
};


#endif //ESDK_MSP_SSLSESSION_H
