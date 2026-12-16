# CMakeList.txt: src 的 CMake 项目，在此处包括源代码并定义
# 项目特定的逻辑。
#
project(eSDK_MSP C CXX)

cmake_minimum_required(VERSION 3.8)

if (POLICY CMP0074)
    cmake_policy(SET CMP0074 NEW)
endif ()

set(CMAKE_EXE_LINKER_FLAGS "/NOLOGO /INCREMENTAL:NO /NXCOMPAT /DYNAMICBASE:NO /SAFESEH /DYNAMICBASE /LARGEADDRESSAWARE")
set(CMAKE_PREFIX_PATH "D:\\Qt\\Qt5.12.9\\5.12.9\\msvc2017")
SET(EXECUTABLE_OUTPUT_PATH ./)
SET(LIBRARY_OUTPUT_PATH ./Release/)
set(CMAKE_CXX_STANDARD 11)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_AUTOMOC ON)
set(CMAKE_AUTORCC ON)
set(CMAKE_AUTOUIC ON)
set(GUI_TYPE WIN32)

#include_directories("E:/code/boost_1_67_vs2017/include/boost-1_69")
set(PlatformDir ${PROJECT_SOURCE_DIR}/../../../Platform)
set(OpenSourceDir ${PROJECT_SOURCE_DIR}/../../../OpenSource)
set(ToolsDir ${PROJECT_SOURCE_DIR}/../../../Tools)
set(ResourceDir ${PROJECT_SOURCE_DIR}/../../resource)
set(TD_SDK_DIR ${PlatformDir}/TD)
include_directories("./"
        "./include"
        "src"
        "src/http"
        "src/common"
        "src/common/win"
        "src/common/log"
        "src/common/json/include"
        src/qt/include
        src/mediasdk/include
        src/renderplayer
        src/exception
        src/util
        src/websocket
	src/sharememory
	src/gui
        ${TD_SDK_DIR}/sdl2/include
        ${TD_SDK_DIR}/openssl/include
        ${TD_SDK_DIR}/security-c/include        
        ${TD_SDK_DIR}/mediastreamer2/include
        ${TD_SDK_DIR}/ortp/include
        ${TD_SDK_DIR}/libyuv/include
        ${TD_SDK_DIR}/srtp/include
        ${TD_SDK_DIR}/RecSDK/include
        ${TD_SDK_DIR}/curl/include
        ${TD_SDK_DIR}/kmcsdk/include
        )


set(MSP_S_SRC
        src/msp_service_s.cpp
        src/common/win/getopt.c
        src/common/win/getopt_long.c
        src/common/log/logsrv.cpp
        src/common/json/json_reader.cpp
        src/common/json/json_value.cpp
        src/common/json/json_writer.cpp
        src/common/json/json_assertions.cpp
        src/window/VideoWindow.cpp
        src/window/VideoWindowHelper.cpp
        src/window/VideoWindowMgr.cpp
        src/AppContext.cpp
        src/get_local_ip.cpp
        src/msp_service_device.cpp
        src/msp_service_media.cpp
        src/msp_service_window.cpp
        src/msp_media_manager.cpp
        src/msp_video_render.cpp
        src/MsgDispatcher.cpp
        src/WsManager.cpp
        src/websocket/iSession.hpp
        src/websocket/iListener.cpp
        src/websocket/SslListener.cpp
        src/websocket/SslSession.cpp
        src/websocket/NormalListener.cpp
        src/websocket/NormalSession.cpp
        src/util/StringUtil.cpp
        src/util/RenderUtil.cpp
        src/websocket/websocketStdafx.cpp
        src/MspSStdafx.cpp
        src/exception/CrashDumper.cpp
        src/mediasdk/voicechannel_ms2.cpp
        src/mediasdk/videochannel_ms2.cpp
        src/kmc_client.cpp
        src/kmc_rtp_module.cpp
        src/mediasdk/ring_stream_mgr.cpp
        src/mediasdk/ring_stream_imp.cpp
        src/mediasdk/media_util.cpp
        src/mediasdk/lpconfig.cpp
        src/mediasdk/yuvframeBuffer.cpp
        src/sharememory/SharedMemory.cpp
        src/renderplayer/render_player.cpp
        src/renderplayer/pushflowplayer.cpp
        src/renderplayer/qtwindowplayer.cpp
        src/gui/video/vplaywindow.cpp
        src/gui/video/vtoolpanel.cpp
        src/gui/video/videoinfo.cpp
        src/gui/video/vsnapshot.cpp		
        src/gui/mq/restateinfo.cpp
        src/gui/customControls/CustomPushButton.cpp
        src/gui/customControls/CustomBackgroundWidget.cpp
        src/CWireShark.cpp
        src/http/http_socket.cpp)



#link_directories(E:/code/boost_1_67_vs2017/lib)
link_directories(${TD_SDK_DIR}/openssl/lib
        ${TD_SDK_DIR}/security-c/lib_r
        ${TD_SDK_DIR}/mediastreamer2/lib
        ${TD_SDK_DIR}/oRTP/lib
        ${TD_SDK_DIR}/SDL2/lib/x86
        ${TD_SDK_DIR}/libyuv/lib
        ${TD_SDK_DIR}/RecSDK/lib
        ${PlatformDir}/Qt
        ${TD_SDK_DIR}/curl/lib_r
        ${TD_SDK_DIR}/kmcsdk/lib
        )

# find qt
find_package(Qt5 COMPONENTS Widgets REQUIRED)

# 将源代码添加到此项目的可执行文件。
add_executable(MSP_S ${MSP_S_SRC} src/msp_s.rc)
#target_link_libraries(${PROJECT_NAME} libeay32.lib ssleay32.lib)
set_target_properties(MSP_S PROPERTIES LINK_FLAGS "/INCREMENTAL:NO  /ignore:4099")
set_target_properties(MSP_S PROPERTIES COMPILE_FLAGS "/EHa" )

target_link_libraries(MSP_S wsock32 ws2_32 libeay32 ssleay32 mediastreamer2 oRTP SDL2 securec Qt5::Widgets RecSDK libcurl kmcsdk)


SET(DllSet
		"${TD_SDK_DIR}/ffmpeg_media_capture.dll"
        "${TD_SDK_DIR}/avcodec.dll"
        "${TD_SDK_DIR}/avutil.dll"
        "${TD_SDK_DIR}/avdevice.dll"
        "${TD_SDK_DIR}/avformat.dll"
        "${TD_SDK_DIR}/avfilter.dll"
        "${TD_SDK_DIR}/swresample.dll"
        "${TD_SDK_DIR}/swscale.dll"
		"${TD_SDK_DIR}/postproc.dll"
        "${TD_SDK_DIR}/dcconf.ini"
        "${TD_SDK_DIR}/CameraBlack.BMP"
        "${TD_SDK_DIR}/libopencore-amrnb-0.dll"
        "${TD_SDK_DIR}/libopencore-amrwb-0.dll"
        "${TD_SDK_DIR}/libvo-amrwbenc-0.dll"
        "${TD_SDK_DIR}/ortp/lib/oRTP.dll"
        "${TD_SDK_DIR}/mediastreamer2/lib/mediastreamer2.dll"
        "${TD_SDK_DIR}/openssl/lib/libeay32.dll"
        "${TD_SDK_DIR}/openssl/lib/ssleay32.dll"
        "${TD_SDK_DIR}/security-c/lib_r/securec.dll"
        "${TD_SDK_DIR}/VideoRender.dll"
        "${TD_SDK_DIR}/sdl2/lib/x86/SDL2.dll"
        "${TD_SDK_DIR}/curl/lib_r/libcurl.dll"
        "${PlatformDir}/win/msvcp100.dll"
        "${PlatformDir}/win/msvcr100.dll"
        "${PlatformDir}/Qt/Qt5Core.dll"
        "${PlatformDir}/Qt/Qt5Gui.dll"    
        "${PlatformDir}/Qt/Qt5Widgets.dll" 
        "${TD_SDK_DIR}/RecSDK/lib/RecSDK.dll"  
        "${TD_SDK_DIR}/VideoRender.dll"  
        "${TD_SDK_DIR}/ACE.dll"	
        "${TD_SDK_DIR}/libmp4v2.dll"
        "${TD_SDK_DIR}/kmcsdk/lib/kmcsdk.dll"
        "${TD_SDK_DIR}/kmcsdk/lib/kmcext.dll"
        "${TD_SDK_DIR}/kmcsdk/lib/kmc.dll"
        "${TD_SDK_DIR}/kmcsdk/lib/sdp.dll"
        "${TD_SDK_DIR}/kmcsdk/lib/libcrypto-1_1.dll"
        )

#install(FILES ${PluginSet} DESTINATION  ${CMAKE_BINARY_DIR}/MSP_S )

#add_custom_target(PluginFiles ALL DEPENDS ${PluginSet})


add_custom_command(TARGET MSP_S POST_BUILD        # Adds a post-build event to MyTest
        COMMAND ${CMAKE_COMMAND} -E copy  # which executes "cmake - E copy_if_different..."
         ${DllSet}
        "${CMAKE_BINARY_DIR}/Product"
        )

add_custom_command(TARGET MSP_S POST_BUILD        # Adds a post-build event to MyTest
        COMMAND ${CMAKE_COMMAND} -E copy_directory  # which executes "cmake - E copy_if_different..."
         ${ToolsDir}/msptools
        "${CMAKE_BINARY_DIR}/Product"
        )

add_custom_command(TARGET MSP_S POST_BUILD        # Adds a post-build event to MyTest
        COMMAND ${CMAKE_COMMAND} -E copy  # which executes "cmake - E copy_if_different..."
        "${CMAKE_BINARY_DIR}/MSP_S/MSP_S.exe"
        "${CMAKE_BINARY_DIR}/Product"
        )

add_custom_command(TARGET MSP_S POST_BUILD        # Adds a post-build event to MyTest
        COMMAND ${CMAKE_COMMAND} -E copy  # which executes "cmake - E copy_if_different..."
        "${CMAKE_BINARY_DIR}/MSP_S/MSP_S.pdb"
        "${CMAKE_BINARY_DIR}/pdbfiles"
        )

add_custom_command(TARGET MSP_S POST_BUILD        # Adds a post-build event to MyTest
        COMMAND ${CMAKE_COMMAND} -E copy_directory # which executes "cmake - E copy_if_different..."
        "${TD_SDK_DIR}/mediastreamer2_pdb"      # <--this is in-file
        "${CMAKE_BINARY_DIR}/pdbfiles"
        )

add_custom_command(TARGET MSP_S POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy
        "${TD_SDK_DIR}/kmcsdk/lib/kmcsdk.pdb"
        "${CMAKE_BINARY_DIR}/pdbfiles"
        )

add_custom_command(TARGET MSP_S POST_BUILD        # Adds a post-build event to MyTest
        COMMAND ${CMAKE_COMMAND} -E copy_directory # which executes "cmake - E copy_if_different..."
        "${TD_SDK_DIR}/mediastreamer2/lib/plugins"      # <--this is in-file
        "${CMAKE_BINARY_DIR}/Product/plugins"
        )
		
add_custom_command(TARGET MSP_S POST_BUILD        # Adds a post-build event to MyTest
        COMMAND ${CMAKE_COMMAND} -E copy_directory # which executes "cmake - E copy_if_different..."
        "${TD_SDK_DIR}/x86"      # <--this is in-file
        "${CMAKE_BINARY_DIR}/Product/x86"
        )

add_custom_command(TARGET MSP_S POST_BUILD        # Adds a post-build event to MyTest
        COMMAND ${CMAKE_COMMAND} -E copy_directory # which executes "cmake - E copy_if_different..."
        "${PROJECT_SOURCE_DIR}/cert"      # <--this is in-file
        "${CMAKE_BINARY_DIR}/Product/cert"
        )

add_custom_command(TARGET MSP_S POST_BUILD        # Adds a post-build event to MyTest
        COMMAND ${CMAKE_COMMAND} -E copy_directory # which executes "cmake - E copy_if_different..."       
        "${PlatformDir}/audio"      # <--this is in-file
        "${CMAKE_BINARY_DIR}/Product/audio"
        )

add_custom_command(TARGET MSP_S POST_BUILD        # Adds a post-build event to MyTest
        COMMAND ${CMAKE_COMMAND} -E copy_directory # which executes "cmake - E copy_if_different..."       
        "${PlatformDir}/Qt/res"      # <--this is in-file
        "${CMAKE_BINARY_DIR}/Product/res"
        )

add_custom_command(TARGET MSP_S POST_BUILD        # Adds a post-build event to MyTest
        COMMAND ${CMAKE_COMMAND} -E copy_directory # which executes "cmake - E copy_if_different..."       
        "${PlatformDir}/Qt/msvc2017/plugins"      # <--this is in-file
        "${CMAKE_BINARY_DIR}/Product/plugins"
        )

add_custom_command(TARGET MSP_S POST_BUILD        # Adds a post-build event to MyTest
        COMMAND ${CMAKE_COMMAND} -E copy_directory # which executes "cmake - E copy_if_different..."
        "${TD_SDK_DIR}/images"      # <--this is in-file
        "${CMAKE_BINARY_DIR}/Product/images"
        )