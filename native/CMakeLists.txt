# Gospodarz wtyczek VST3 (tylko Windows). Buduje go `npm run build:vst`; wynik: dist-electron/vst-host.node.
cmake_minimum_required(VERSION 3.25)
project(vst-host LANGUAGES CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_MSVC_RUNTIME_LIBRARY MultiThreaded) # bez wymagania pakietu Visual C++ u użytkownika
include(FetchContent)
# Steinberg VST 3 SDK 3.8.1 (MIT); potrzebne są tylko trzy części
foreach(part base pluginterfaces public.sdk)
  string(REPLACE "." "_" name ${part})
  if(part STREQUAL "base")
    set(rev fcf9da0bd27a16f7f03773a3a39822f28f5c8477)
  elseif(part STREQUAL "pluginterfaces")
    set(rev 4f547e8e102b47de4a8b8aaf343c73b700786372)
  else()
    set(rev 586dc5e6c8012c3e4b01c79389375cbe96bdb1da)
  endif()
  string(REPLACE "." "_" repo ${part})
  # SOURCE_SUBDIR bez pliku CMake: tylko pobranie
  FetchContent_Declare(vst_${name} URL https://github.com/steinbergmedia/vst3_${repo}/archive/${rev}.tar.gz
    SOURCE_DIR ${CMAKE_BINARY_DIR}/sdk/${part} SOURCE_SUBDIR none)
  FetchContent_MakeAvailable(vst_${name})
endforeach()
FetchContent_Declare(napi URL https://github.com/nodejs/node-api-headers/archive/refs/tags/v1.9.0.tar.gz SOURCE_SUBDIR none)
FetchContent_MakeAvailable(napi)

set(S ${CMAKE_BINARY_DIR}/sdk)
set(H ${S}/public.sdk/source/vst/hosting)
file(GLOB BASE ${S}/base/source/*.cpp ${S}/base/thread/source/*.cpp ${S}/pluginterfaces/base/*.cpp)
add_library(vst-host MODULE vst-host.cpp ${BASE}
  ${H}/module.cpp ${H}/module_win32.cpp ${H}/hostclasses.cpp ${H}/pluginterfacesupport.cpp ${H}/connectionproxy.cpp
  ${H}/eventlist.cpp ${H}/parameterchanges.cpp ${H}/processdata.cpp
  ${S}/public.sdk/source/common/memorystream.cpp ${S}/public.sdk/source/common/threadchecker_win32.cpp ${S}/public.sdk/source/common/commonstringconvert.cpp
  ${S}/public.sdk/source/vst/utility/stringconvert.cpp ${S}/public.sdk/source/vst/vstinitiids.cpp)
target_include_directories(vst-host PRIVATE ${S} ${napi_SOURCE_DIR}/include)
target_compile_definitions(vst-host PRIVATE UNICODE _UNICODE NOMINMAX WIN32_LEAN_AND_MEAN $<IF:$<CONFIG:Debug>,DEVELOPMENT=1,RELEASE=1>)
target_compile_options(vst-host PRIVATE /EHsc /utf-8)
target_link_libraries(vst-host PRIVATE ole32 shell32 user32)
set_target_properties(vst-host PROPERTIES PREFIX "" SUFFIX ".node")
