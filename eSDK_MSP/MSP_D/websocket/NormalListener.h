//
// Created by p00451414 on 2019/6/20.
//

#ifndef ESDK_MSP_NORMALLISTENER_H
#define ESDK_MSP_NORMALLISTENER_H
#pragma once
#include "iListener.h"

class NormalSession;
class NormalListener:public iListener {
public:
    NormalListener(const std::string &addressStr, unsigned short port, boost::asio::io_context& ioc);
    ~NormalListener();

private:
    void do_accept();
private:
};


#endif //ESDK_MSP_NORMALLISTENER_H
