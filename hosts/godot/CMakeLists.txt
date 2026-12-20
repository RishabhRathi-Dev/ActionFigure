cmake_minimum_required(VERSION 3.23)
project(ActionFigureGodot LANGUAGES CXX)

# Isolate host SDK settings from the main native build. Both DLLs link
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

if(AF_BUILD_AUTHORING AND AF_BUILD_RUNTIME)
    # Generate goals at build time. Neither the planner nor a baked solution
    # travels with the game. The host supplies impulses only at live ticks.
    add_executable(af_godot_reference reference.cpp)
    af_target(af_godot_reference)
    target_link_libraries(af_godot_reference PRIVATE af_planning)
    set(goals "${CMAKE_CURRENT_BINARY_DIR}/walk_goals.hpp")
    add_custom_command(OUTPUT "${goals}"
        COMMAND af_godot_reference "${goals}"
        DEPENDS af_godot_reference
        VERBATIM)

    add_library(af_godot_body SHARED body.cpp "${goals}")
    target_include_directories(af_godot_body PRIVATE "${CMAKE_CURRENT_BINARY_DIR}")
    target_link_libraries(af_godot_body PRIVATE af_runtime godot::cpp)
    set_target_properties(af_godot_body PROPERTIES
        RUNTIME_OUTPUT_DIRECTORY "$<1:${CMAKE_BINARY_DIR}/live>"
        PREFIX "")
    foreach(resource project.godot body.gdextension live.gd live.tscn export_presets.cfg)
        configure_file("live/${resource}" "live/${resource}" COPYONLY)
    endforeach()
endif()
