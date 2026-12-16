//
// Created by p00451414 on 2019/5/14.
//

#ifndef ESDK_MSP_SSLSESSION_H
#define ESDK_MSP_SSLSESSION_H
#pragma once


#include <boost/asio/ip/tcp.hpp>


#include "iSession.hpp"

class SslListener;

class SslSession : public iSession<boost::asio::ssl::stream<boost::asio::ip::tcp::socket &>> {
public:
    SslSession(boost::asio::ip::tcp::socket, boost::asio::ssl::context &, long, SslListener *, int type = 0);

    ~SslSession(void);

public:

    void run();
    void close();

private:
    boost::asio::ip::tcp::socket *socket_;
};


#endif //ESDK_MSP_SSLSESSION_H
