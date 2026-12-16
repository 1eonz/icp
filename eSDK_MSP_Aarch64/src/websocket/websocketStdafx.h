//
// Created by p00451414 on 2019/7/10.
//

#ifndef ESDK_MSP_WEBSOCKETSTDAFX_H
#define ESDK_MSP_WEBSOCKETSTDAFX_H

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#endif

#pragma once

#include <boost/asio/ip/tcp.hpp>
#include <boost/asio/ssl/stream.hpp>
#include <boost/asio/strand.hpp>
#include <boost/asio/bind_executor.hpp>
#include <boost/beast/core.hpp>
#include <boost/beast/websocket.hpp>
#include <boost/thread/thread.hpp>

#include <memory>
#include <string>
#include "msp_common_def.h"
#endif //ESDK_MSP_WEBSOCKETSTDAFX_H
