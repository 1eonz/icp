# CMakeList.txt: 顶层 CMake 项目文件，在此处执行全局配置
# 并包含子项目。
#
project(eSDK_MSP C CXX)

cmake_minimum_required(VERSION 3.8)


foreach (policy
        CMP0074)
    if (POLICY ${policy})
        cmake_policy(SET ${policy} NEW)
    endif ()
endforeach ()


set(CMAKE_CXX_STANDARD 11)
set(BOOST_ROOT  $ENV{BOOST_ROOT_USER})

if (MSVC)
endif ()
if (MINGW OR CYGWIN)
    add_definitions(-O3)
    link_libraries(ws2_32 mswsock)
    if (USE_32BITS)
        message("build x86 target")
        set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS} -m32")
    else ()
        message("build x64 target")
        set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS} -m64")
    endif (USE_32BITS)
endif ()


ADD_DEFINITIONS(-DBOOST_COROUTINES_NO_DEPRECATION_WARNING -DBOOST_THREAD_PROVIDES_NESTED_LOCKS -DACE_HAS_POSIX_TIME -DACE_LACKS_TIMESPEC_T -D_CRT_SECURE_NO_WARNINGS)

macro(get_WIN32_WINNT version)
    if (WIN32 AND CMAKE_SYSTEM_VERSION)
        set(ver ${CMAKE_SYSTEM_VERSION})
        string(REPLACE "." "" ver ${ver})
        string(REGEX REPLACE "([0-9])" "0\\1" ver ${ver})
        set(${version} "0x${ver}")
    endif ()
endmacro()
get_WIN32_WINNT(ver)

add_definitions(-D_WIN32_WINNT=${ver})
ADD_DEFINITIONS(-DBOOST_THREAD_VERSION=4)

set(Boost_USE_STATIC_LIBS ON) # enable dynamic linking
set(Boost_USE_MULTITHREAD ON)  # enable multithreading
set(Boost_USE_STATIC_RUNTIME OFF)



message(${CMAKE_BINARY_DIR})


find_package(BOOST REQUIRED)
#find_package(OpenSSL REQUIRED)


if (NOT Boost_FOUND)
    include_directories($ENV{BOOST_INCLUDEDIR_USER})
    LINK_DIRECTORIES(${CMAKE_LIBRARY_PATH} $ENV{BOOST_LIBRARYDIR_USER})
    message("not use found boost package")
    message("set boost includes: $ENV{BOOST_INCLUDEDIR_USER}")
    message("set boost libs: $ENV{BOOST_LIBRARYDIR_USER}")
else ()
    message("found boost package")
    include_directories(${Boost_INCLUDE_DIR})
    LINK_DIRECTORIES(${CMAKE_LIBRARY_PATH} $ENV{BOOST_LIBRARYDIR})
    message("includes: ${Boost_INCLUDE_DIRS}")
    message("libs: $ENV{BOOST_LIBRARYDIR}")
endif ()

MESSAGE(${PROJECT_SOURCE_DIR})
link_directories("${PROJECT_SOURCE_DIR}/MSP_S/lib")

include_directories("./"
        "MSP_S/"
        )


# 包含子项目。
add_subdirectory("MSP_S")
add_subdirectory("MSP_D")

#SET(OUTPUT_DIR ${PROJECT_SOURCE_DIR}/build)
#set(CMAKE_RUNTIME_OUTPUT_DIRECTORY_RELEASE ${PROJECT_SOURCE_DIR}/build/release)
#set(CMAKE_RUNTIME_OUTPUT_DIRECTORY_DEBUG ${PROJECT_SOURCE_DIR}/build/debug)

add_custom_target(eSDK_MSP ALL COMMAND ${CMAKE_COMMAND} -E make_directory ${CMAKE_BINARY_DIR}/Product/plugins  ${CMAKE_BINARY_DIR}/sdktools ${CMAKE_BINARY_DIR}/pdbfiles) 



