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
    set(goals "${CMAKE_CURRENT_BINARY_DIR}/motion_bind.hpp")
    set(assets)
    foreach(index RANGE 71)
        list(APPEND assets "${CMAKE_CURRENT_BINARY_DIR}/live/${index}.afmotion")
    endforeach()
    add_custom_command(OUTPUT "${goals}" ${assets}
        COMMAND af_godot_reference "${goals}" "${CMAKE_CURRENT_BINARY_DIR}/live"
        DEPENDS af_godot_reference
        VERBATIM)

    # Muscle Studio can compile a walk at edit time. The game DLL still
    # consumes only owned targets and never links the authoring graph.
    add_library(af_godot_compiler SHARED walk_compiler.cpp)
    af_target(af_godot_compiler)
    target_include_directories(af_godot_compiler SYSTEM PRIVATE
        "$<TARGET_PROPERTY:godot::cpp,INTERFACE_INCLUDE_DIRECTORIES>")
    target_link_libraries(af_godot_compiler PRIVATE af_authoring af_planning af_csv godot::cpp)
    set_target_properties(af_godot_compiler PROPERTIES
        RUNTIME_OUTPUT_DIRECTORY "$<1:${CMAKE_CURRENT_BINARY_DIR}/live>"
        PREFIX "")

    add_library(af_godot_body SHARED body.cpp "${goals}" ${assets})
    target_include_directories(af_godot_body PRIVATE "${CMAKE_CURRENT_BINARY_DIR}" "${CMAKE_CURRENT_SOURCE_DIR}")
    target_link_libraries(af_godot_body PRIVATE af_runtime godot::cpp)
    set_target_properties(af_godot_body PROPERTIES
        RUNTIME_OUTPUT_DIRECTORY "$<1:${CMAKE_BINARY_DIR}/live>"
        PREFIX "")
    set(scene_files project.godot body.gdextension compiler.gdextension live.gd live.tscn export_presets.cfg
                    walks.gd walk_checks.gd walk_editor.gd walk_editor_checks.gd air_checks.gd
                    anatomy.gd checks.gd kit.gd help_panel.gd help_checks.gd rig_designer.gd
                    exact_json.gd profiles.gd projects.gd project_checks.gd
                    baked_clip.gd baked_view.gd baked_checks.gd release_check.gd studio.gd stage.gd takes.gd
                    body_batch.gd ensemble.gd correction.gd elastic.gd locomotion.gd drive_panel.gd trace.gd)
    file(MAKE_DIRECTORY "${CMAKE_CURRENT_BINARY_DIR}/live")
    configure_file("../../fixtures/walk/crocodile-fish.af.json" "live/crocodile-fish.af.json" COPYONLY)
    add_custom_target(af_godot_scene
        COMMAND "${CMAKE_COMMAND}" -E copy_if_different ${scene_files} "${CMAKE_CURRENT_BINARY_DIR}/live"
        WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}/live"
        VERBATIM)
    add_dependencies(af_godot_body af_godot_scene af_godot_compiler)
endif()
