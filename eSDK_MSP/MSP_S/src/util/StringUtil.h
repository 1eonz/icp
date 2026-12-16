//
// Created by p00451414 on 2019/7/8.
//

#ifndef ESDK_MSP_STRINGUTIL_H
#define ESDK_MSP_STRINGUTIL_H
#pragma once

#define MAX_STR_LEN 1024

#define WIN32_LEAN_AND_MEAN

#include <Windows.h>
#include "json.h"
#include <fstream>
#include <stdlib.h>
#include <string>


class StringUtil {
public:
    static void stringToLPCWSTR(std::string, wchar_t *);


    //使用需要捕获异常
    static Json::Value readFromJsonFile(const std::string &);

    //使用需要捕获异常
    static void writeToJsonFile(Json::Value &, const std::string &);

    //使用需要捕获异常
    static bool write2IniFile(const char *, const char *, const char *, const char *);

    //使用需要捕获异常
    static int readIntFromIniFile(const char *, const char *, int, const char *);

    //使用需要捕获异常
    static void readStringFromIniFile(const char *, const char *, const char *, char *, unsigned long, const char *);

    //判断字符串是否是utf-8编码的字符串
    static BOOL IsTextUTF8(const char* str, ULONGLONG length);

    //UTF8转换为Unicode
    static bool UTF8ToUnicode(const char* UTF8, wchar_t* strUnicode);

    //string转换为wstring
    static std::wstring string2wstring(std::string str);

    //wstring转换为string
    static std::string wstring2string(std::wstring wstr);

public:

    static std::string TrueStr;
};


#endif //ESDK_MSP_STRINGUTIL_H
