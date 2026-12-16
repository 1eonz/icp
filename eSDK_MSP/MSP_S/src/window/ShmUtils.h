//
// Created by p00451414 on 2019/4/15.
//

#ifndef ESDK_MSP_SHMUTILS_H
#define ESDK_MSP_SHMUTILS_H
#pragma once



//[doc_shared_memory
#include <boost/interprocess/detail/config_begin.hpp>
#include <boost/interprocess/managed_shared_memory.hpp>
#include <boost/interprocess/shared_memory_object.hpp>
#include <boost/interprocess/mapped_region.hpp>
#include <boost/interprocess/ipc/message_queue.hpp>
#include <boost/thread/thread.hpp>

#include <boost/bind.hpp>
#include <boost/asio.hpp>
#include "windows.h"

#define UM_SET_PARENT_HWND                WM_APP+1024
#define UM_SEND_PARENT_RECT                WM_APP+1025


static const char *parentHwnd = "ICPParentHwnd";
static const char *parentRect = "ICPParentRect";


typedef struct shm_remove {
    const char *_memoryLabel = NULL;

    shm_remove(const char *memoryLabel) : _memoryLabel(memoryLabel) {
        boost::interprocess::shared_memory_object::remove(memoryLabel);
    }

    ~shm_remove() {
        if (NULL != _memoryLabel) {
            boost::interprocess::shared_memory_object::remove(_memoryLabel);
        }
    }
} SchmGC;

typedef struct Parent_Move {
    int xPos;
    int yPos;

    Parent_Move() : xPos(0), yPos(0) {};

    Parent_Move(int x, int y) : xPos(x), yPos(y) {

    };

    ~Parent_Move() {};
} ParentMove;

typedef struct mq_remove {
    const char *_mqLabel = NULL;

    mq_remove(const char *mqLabel) : _mqLabel(mqLabel) {
        boost::interprocess::message_queue::remove(_mqLabel);
    }

    ~mq_remove() {
        if (NULL != _mqLabel) {
            boost::interprocess::message_queue::remove(_mqLabel);
        }
    }

} MqGc;

#endif //ESDK_MSP_SHMUTILS_H

