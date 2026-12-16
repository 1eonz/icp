//
// Created by p00451414 on 2019/6/20.
//

#ifndef ESDK_MSP_SSLLISTENER_H
#define ESDK_MSP_SSLLISTENER_H

#pragma once

#include "iListener.h"

class SslSession;

class SslListener : public iListener {
public:
    SslListener(const std::string &addressStr, unsigned short port, boost::asio::io_context &ioc);

    ~SslListener();


private:
    void do_accept();

    void load_server_certificate();


private:
    boost::asio::ssl::context *ctx_;
    std::list<SslSession *> list_;
};

#endif //ESDK_MSP_SSLLISTENER_H
