# CMakeList.txt: src 的 CMake 项目，在此处包括源代码并定义
# 项目特定的逻辑。
#
project(eSDK_MSP C CXX)

cmake_minimum_required(VERSION 3.8)

if (POLICY CMP0074)
    cmake_policy(SET CMP0074 NEW)
endif ()

#include_directories("E:/code/boost_1_67_vs2017/include/boost-1_69")
set(PlatformDir ${PROJECT_SOURCE_DIR}/../../../Platform)
set(OpenSourceDir ${PROJECT_SOURCE_DIR}/../../../OpenSource)
set(MspSDir ${PROJECT_SOURCE_DIR}/../MSP_S)
set(ToolsDir ${PROJECT_SOURCE_DIR}/../../../Tools)
set(CMAKE_EXE_LINKER_FLAGS "/NOLOGO /INCREMENTAL:NO /NXCOMPAT:NO /DYNAMICBASE:NO")

include_directories("./"
        ${PlatformDir}/TD/curl/include
        ${PlatformDir}/TD/openssl/include
        ${PlatformDir}/TD/security-c/include
        ${PROJECT_SOURCE_DIR}/
        ${MspSDir}/src/common/
        ${MspSDir}/src/common/log
        ${MspSDir}/src/common/json/include
        ${MspSDir}/src/util
        ${MspSDir}/src/ui
        ${MspSDir}/src/exception
        ${PROJECT_BINARY_DIR}/..
        )

set(TD_SDK_DIR ${PlatformDir}/TD)


set(MSP_D_SRC
        wsService_d.cpp
        msp_service_tray.cpp
        ${MspSDir}/src/common/log/logsrv.cpp
        ${MspSDir}/src/common/json/json_reader.cpp
        ${MspSDir}/src/common/json/json_value.cpp
        ${MspSDir}/src/common/json/json_writer.cpp
        ${MspSDir}/src/common/json/json_assertions.cpp
        util/CertUtil.hpp
        websocket/NormalListener.cpp
        websocket/iListener.cpp
        websocket/SslListener.cpp
        websocket/iSession.hpp
        websocket/NormalSession.cpp
        websocket/SslSession.cpp
        MsgDispatcher.cpp
        NativeWindowDevice.cpp
        WsManager.cpp
        http_socket.cpp
        ui/BorderlessWindow.cpp
        ui/ControlWindow.cpp
        ui/CButton.cpp
        ${MspSDir}/src/util/StringUtil.cpp
        ${MspSDir}/src/exception/CrashDumper.cpp
        websocket/websocketStdafx.cpp MspDStdafx.cpp)


#link_directories(E:/code/boost_1_67_vs2017/lib)
link_directories(${PlatformDir}/TD/openssl/lib
        ${PlatformDir}/TD/security-c/lib_r
        ${PlatformDir}/TD/curl/lib_r
        )


#file( GLOB ICON_SRC msp_d.rc )

# 将源代码添加到此项目的可执行文件。
add_executable(MSP_D WIN32 ${MSP_D_SRC} msp_d.rc)
#SET_TARGET_PROPERTIES(MSP_D PROPERTIES LINK_FLAGS    "/MANIFESTUAC:\"level='requireAdministrator' uiAccess='false'\" /SUBSYSTEM:WINDOWS")
#target_link_libraries(${PROJECT_NAME} libeay32.lib ssleay32.lib)
#SET(CMAKE_EXE_LINKER_FLAGS     "${CMAKE_EXE_LINKER_FLAGS} /level='requireAdministrator' /uiAccess='false'")
#SET_TARGET_PROPERTIES(MSP_D PROPERTIES LINK_FLAGS "/level='requireAdministrator' /uiAccess='false'")
#SET_TARGET_PROPERTIES(MSP_D PROPERTIES LINK_FLAGS    "/MANIFESTUAC:\"level\"=\"requireAdministrator\"")
set_target_properties(MSP_D PROPERTIES COMPILE_FLAGS "/EHa" )

target_link_libraries(MSP_D wsock32 ws2_32 libeay32 ssleay32 securec libcurl)


#install(FILES ${PluginSet} DESTINATION  ${CMAKE_BINARY_DIR}/MSP_S )

#add_custom_target(PluginFiles ALL DEPENDS ${PluginSet})

add_custom_command(TARGET MSP_D POST_BUILD        # Adds a post-build event to MyTest
        COMMAND ${CMAKE_COMMAND} -E copy  # which executes "cmake - E copy_if_different..."
        #"F:/resource-js.js"        
        "${CMAKE_BINARY_DIR}/MSP_D/MSP_D.exe"
        "${CMAKE_BINARY_DIR}/Product"
        )

add_custom_command(TARGET MSP_D POST_BUILD        # Adds a post-build event to MyTest
        COMMAND ${CMAKE_COMMAND} -E copy  # which executes "cmake - E copy_if_different..."
        #"F:/resource-js.js"
        "${ToolsDir}/msptools/MSP_Config.ini"
        "${CMAKE_BINARY_DIR}/sdktools"
        )

add_custom_command(TARGET MSP_D POST_BUILD        # Adds a post-build event to MyTest
        COMMAND ${CMAKE_COMMAND} -E copy_directory # which executes "cmake - E copy_if_different..."
        "${ToolsDir}/sdktools"      # <--this is in-file
        "${CMAKE_BINARY_DIR}/sdktools"
        )

add_custom_command(TARGET MSP_D POST_BUILD        # Adds a post-build event to MyTest
        COMMAND ${CMAKE_COMMAND} -E copy  # which executes "cmake - E copy_if_different..."
        "${CMAKE_BINARY_DIR}/MSP_D/MSP_D.pdb"
        "${CMAKE_BINARY_DIR}/pdbfiles"
        )

