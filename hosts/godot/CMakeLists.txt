cmake_minimum_required(VERSION 3.23)
project(ActionFigureGodot LANGUAGES CXX)

# Isolate host SDK settings from the main native build. The probe needs only
# the runtime branch and godot-cpp's RefCounted bindings.
set(BUILD_TESTING OFF CACHE BOOL "")
set(GODOTCPP_BUILD_PROFILE "${CMAKE_CURRENT_SOURCE_DIR}/profile.json" CACHE FILEPATH "")
set(GODOTCPP_TARGET "template_release" CACHE STRING "")
set(GODOTCPP_DISABLE_EXCEPTIONS OFF CACHE BOOL "")
if(NOT EXISTS "${GODOT_CPP}/CMakeLists.txt")
    message(FATAL_ERROR "Set GODOT_CPP to the unpacked godot-cpp 4.4.1 source folder")
endif()
add_subdirectory("${GODOT_CPP}" bindings EXCLUDE_FROM_ALL)
add_subdirectory(../.. actionfigure EXCLUDE_FROM_ALL)

add_library(af_godot SHARED arm.cpp)
target_link_libraries(af_godot PRIVATE af_runtime godot::cpp)
set_target_properties(af_godot PROPERTIES
    RUNTIME_OUTPUT_DIRECTORY "$<1:${CMAKE_BINARY_DIR}/project>"
    PREFIX "")
foreach(resource project.godot af.gdextension replay.gd replay.tscn export_presets.cfg)
    configure_file("project/${resource}" "project/${resource}" COPYONLY)
endforeach()
