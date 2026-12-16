/********************************************************************
filename		: 	Singleton.h
author			:	zhangfeng
created		    :	2020/12/2
description		:	单例模板
copyright		:	Copyright (C) 2020-2022
history			:	2020/12/2 初始版本
*********************************************************************/
#ifndef SINGLETON_H
#define SINGLETON_H
#include <memory>
#include <mutex>

//单例模板
template <typename T>
class Singleton {
public:
    static T& GetInstance();

private:
    static std::unique_ptr<T> instance;
};

template <typename T>
std::unique_ptr<T> Singleton<T>::instance;

template <typename T>
T& Singleton<T>::GetInstance()
{
    static std::once_flag sflag;
    std::call_once(sflag, [&](){
        instance.reset(new T());
    });
    return *instance;
}

#define SINGLETON(Class)                           \
private:                                           \
    Class(const Class &other) = delete;            \
    Class& operator=(const Class &other) = delete; \
    friend class Singleton<Class>;                 \
    friend struct std::default_delete<Class>;


#endif // SINGLETON_H