//
// Created by p00451414 on 2019/6/20.
//

#ifndef ESDK_MSP_ILISTENER_H
#define ESDK_MSP_ILISTENER_H
#pragma once

#include "websocketStdafx.h"
#include "wsService_d.h"
#include "MspDStdafx.h"


class iListener : public std::enable_shared_from_this<iListener> {
public:

    iListener(const std::string &, unsigned short, boost::asio::io_context &);

    ~iListener();
    static std::atomic_long total;
public:
    void run();

protected:

    virtual void do_accept() = 0;


protected:
    boost::asio::ip::tcp::acceptor *acceptor_ = nullptr;
};


#endif //ESDK_MSP_ILISTENER_H
