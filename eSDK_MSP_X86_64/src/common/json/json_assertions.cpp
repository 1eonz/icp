//
// Created by p00451414 on 2019/9/17.
//

#include "include/json_assertions.h"
#include "include/value.h"

void JSON_AS_JUDGE_MESSAGE(bool condition, std::string message) {
    if (!condition) {
        JSON_FAIL_MESSAGE(message);
    }
}


void JSON_FAIL_MESSAGE(std::string message) {
    std::ostringstream oss;
    oss << message;
    Json::throwLogicError(oss.str());
    abort();
}

void JSON_AS_JUDGE(bool condition) {
    if (!(condition)) {
        Json::throwLogicError("assert json failed");
    }
}


