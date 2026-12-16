# CMakeList.txt: src 的 CMake 项目，在此处包括源代码并定义
# 项目特定的逻辑。
#
project(MSP_S C CXX)

cmake_minimum_required(VERSION 3.8)

if (POLICY CMP0074)
    cmake_policy(SET CMP0074 NEW)
endif ()

macro(get_WIN32_WINNT version)
    if (WIN32 AND CMAKE_SYSTEM_VERSION)
        set(ver ${CMAKE_SYSTEM_VERSION})
        string(REPLACE "." "" ver ${ver})
        string(REGEX REPLACE "([0-9])" "0\\1" ver ${ver})
        set(${version} "0x${ver}")
    endif ()
endmacro()
get_WIN32_WINNT(ver)

#add_definitions(-D_WIN32_WINNT=${ver})
ADD_DEFINITIONS(-DBOOST_THREAD_VERSION=4)
ADD_DEFINITIONS(-DCMAKE_BUILD_TYPE=Release -DBOOST_THREAD_USES_DATETIME -DBOOST_COROUTINES_NO_DEPRECATION_WARNING -DBOOST_THREAD_PROVIDES_NESTED_LOCKS -DBOOST_LOG_DYN_LINK -DACE_HAS_POSIX_TIME -DACE_LACKS_TIMESPEC_T -D_CRT_SECURE_NO_WARNINGS)

set(Boost_USE_STATIC_LIBS ON) # enable dynamic linking
set(Boost_USE_MULTITHREAD ON)  # enable multithreading
set(Boost_USE_STATIC_RUNTIME OFF)# not allowed use static lib

#set(CMAKE_EXE_LINKER_FLAGS "/NOLOGO /INCREMENTAL:NO /NXCOMPAT /DYNAMICBASE:NO /SAFESEH /DYNAMICBASE") #windows 
set(CMAKE_CXX_STANDARD 11)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_C_FLAGS "${CMAKE_C_FLAGS} -fpermissive")
set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS} -fpermissive -pthread")
#set(CMAKE_AUTOMOC ON) #Qt编译
#set(CMAKE_AUTORCC ON) #Qt编译
#set(CMAKE_AUTOUIC ON) #Qt编译
#set(GUI_TYPE Linux)

SET(EXECUTABLE_OUTPUT_PATH ${PROJECT_SOURCE_DIR})
message("project_src_dir" ${PROJECT_SOURCE_DIR})
SET(LIBRARY_OUTPUT_PATH ${PROJECT_SOURCE_DIR}/lib)
set(TOOLS_DIR ${PROJECT_SOURCE_DIR}/tools)  
set(LIBRARY_INPUT_DIR ${PROJECT_SOURCE_DIR}/3rdparty/aarch64_linux)
message("LIBRARY_INPUT_DIR " ${LIBRARY_INPUT_DIR})
set(RESOURCES_DIR ${PROJECT_SOURCE_DIR}/res)  

#set(CMAKE_PREFIX_PATH ${LIBRARY_INPUT_DIR}/Qt/msvc2017)  #Qt编译
include_directories(
		"./"
        "src"
        "src/common"
#        "src/common/win"
        "src/common/log"
#        "src/common/json/include"
#        src/qt/include
        src/mediasdk/include
        src/renderplayer
        src/util
        src/websocket
#        src/sharememory
#        src/gui
#        ${LIBRARY_INPUT_DIR}/sdl2/include
        ${LIBRARY_INPUT_DIR}/boost/include
        ${LIBRARY_INPUT_DIR}/openssl/include
        ${LIBRARY_INPUT_DIR}/security-c/include        
        ${LIBRARY_INPUT_DIR}/mediastream2/include
        ${LIBRARY_INPUT_DIR}/ortp/include
        ${LIBRARY_INPUT_DIR}/srtp/include
        ${LIBRARY_INPUT_DIR}/ffmpeg/include
        ${LIBRARY_INPUT_DIR}/libvorbis/include
        ${LIBRARY_INPUT_DIR}/libv4l/include
        ${LIBRARY_INPUT_DIR}/libtheora/include
        ${LIBRARY_INPUT_DIR}/libogg/include
        ${LIBRARY_INPUT_DIR}/opencore-amr/include
        ${LIBRARY_INPUT_DIR}/speex/include
        ${LIBRARY_INPUT_DIR}/gsm/include 
        ${LIBRARY_INPUT_DIR}/alsa/include 
        ${LIBRARY_INPUT_DIR}/libyuv/include 
        ${LIBRARY_INPUT_DIR}/libmpv/include
)


set(MSP_S_SRC
        src/msp_service_s.cpp
#        src/common/win/getopt.c
#        src/common/win/getopt_long.c
        src/common/log/logsrv.cpp
        src/common/json/json_reader.cpp
        src/common/json/json_value.cpp
        src/common/json/json_writer.cpp
        src/common/json/json_assertions.cpp
#        src/window/VideoWindow.cpp
#        src/window/VideoWindowHelper.cpp
#        src/window/VideoWindowMgr.cpp
        src/AppContext.cpp
        src/CWireShark.cpp
        src/get_local_ip.cpp
        src/msp_service_device.cpp
        src/msp_service_media.cpp
        src/msp_service_window.cpp
        src/msp_media_manager.cpp
        src/msp_video_render.cpp
        src/MsgDispatcher.cpp
        src/mpv_player.cpp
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
        src/mediasdk/voicechannel_ms2.cpp
        src/mediasdk/videochannel_ms2.cpp
        src/mediasdk/ring_stream_mgr.cpp
        src/mediasdk/ring_stream_imp.cpp
        src/mediasdk/media_util.cpp
        src/mediasdk/lpconfig.cpp
        src/mediasdk/yuvframeBuffer.cpp
#        src/sharememory/SharedMemory.cpp
        src/renderplayer/render_player.cpp
        src/renderplayer/pushflowplayer.cpp
 #       src/renderplayer/qtwindowplayer.cpp
 #       src/gui/video/vplaywindow.cpp
 #       src/gui/video/vtoolpanel.cpp
 #       src/gui/video/videoinfo.cpp
 #       src/gui/video/vsnapshot.cpp		
 #       src/gui/mq/restateinfo.cpp
 #       src/gui/customControls/CustomPushButton.cpp
 #       src/gui/customControls/CustomBackgroundWidget.cpp
)
 
link_directories(
        ${LIBRARY_INPUT_DIR}/openssl/lib
        ${LIBRARY_INPUT_DIR}/boost/lib
        ${LIBRARY_INPUT_DIR}/security-c/lib
        ${LIBRARY_INPUT_DIR}/mediastream2/lib
        ${LIBRARY_INPUT_DIR}/ortp/lib
        ${LIBRARY_INPUT_DIR}/libvorbis/lib
        ${LIBRARY_INPUT_DIR}/libv4l/lib
        ${LIBRARY_INPUT_DIR}/libtheora/lib
        ${LIBRARY_INPUT_DIR}/libogg/lib
        ${LIBRARY_INPUT_DIR}/ffmpeg/lib
        ${LIBRARY_INPUT_DIR}/opencore-amr/lib
        ${LIBRARY_INPUT_DIR}/openh264
        ${LIBRARY_INPUT_DIR}/speex/lib
        ${LIBRARY_INPUT_DIR}/srtp/lib  
        ${LIBRARY_INPUT_DIR}/gsm/lib  
        ${LIBRARY_INPUT_DIR}/alsa/lib
        ${LIBRARY_INPUT_DIR}/libyuv/lib
        ${LIBRARY_INPUT_DIR}/libmpv/lib
)

# find qt
# find_package(Qt5 COMPONENTS Widgets REQUIRED)  #Qt编译

# 将源代码添加到此项目的可执行文件。
add_executable(MSP_S ${MSP_S_SRC})
#target_link_libraries(${PROJECT_NAME} libeay32.lib ssleay32.lib)
#set_target_properties(MSP_S PROPERTIES LINK_FLAGS "/INCREMENTAL:NO  /ignore:4099") #windows

# wsock32 ws2_32 SDL2 Qt5::Widgets   #Qt编译
# libeay32 ssleay32                  #windows openssl
target_link_options(MSP_S PRIVATE "-Wl,--allow-shlib-undefined")
target_link_libraries(MSP_S ssl crypto mpv mediastreamer ortp securec boost_atomic boost_filesystem boost_system boost_thread boost_chrono boost_log boost_log_setup ortp ogg speex speexdsp vorbis vorbisenc vorbisfile theora theoradec theoraenc opencore-amrwb opencore-amrnb avutil swscale swresample avformat avfilter avdevice avcodec openh264 v4l2 asound stdc++ yuv v4lconvert srtp -std=gnu11 m )
#target_link_libraries(libpthread /usr/local/gcc-linaro-4.9.4-2017.01-x86_64_aarch64-linux-gnu/aarch64-linux-gnu/libc/usr/lib)
install(TARGETS MSP_S DESTINATION bin)
