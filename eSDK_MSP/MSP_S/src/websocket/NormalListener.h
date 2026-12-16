//
// Created by p00451414 on 2019/5/14.
//

#ifndef ESDK_MSP_NORMALLISTENER_H
#define ESDK_MSP_NORMALLISTENER_H
#pragma once

#include "iListener.h"
#include <list>


class NormalListener : public iListener {
public:
    NormalListener(const std::string &addressStr, unsigned short port, boost::asio::io_context &ioc);

    ~NormalListener();

	virtual void close_Listener();


protected:
    int m_iPort;
    void do_accept();



};


#endif //ESDK_MSP_NORMALLISTENER_H
