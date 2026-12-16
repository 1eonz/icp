//
// Created by p00451414 on 2019/5/14.
//

#ifndef ESDK_MSP_SSLLISTENER_H
#define ESDK_MSP_SSLLISTENER_H
#pragma once

#include "iListener.h"



class SslListener : public iListener {
public:
    SslListener(const std::string &addressStr, unsigned short port, boost::asio::io_context &ioc);

    ~SslListener();
    virtual void close_Listener();

protected:
    void do_accept();

private:

    void load_server_certificate();


private:
    int m_iPort;
    boost::asio::ssl::context *ctx_;
};


#endif //ESDK_MSP_SSLLISTENER_H
