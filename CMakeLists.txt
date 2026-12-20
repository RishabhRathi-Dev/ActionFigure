cmake_minimum_required(VERSION 3.23)
project(ActionFigure VERSION 0.1.0 LANGUAGES CXX)

include(CTest)
option(AF_SANITIZE "Instrument native code with AddressSanitizer" OFF)
option(AF_BUILD_AUTHORING "Build motion planning, authoring and the batch worker" ON)
option(AF_BUILD_RUNTIME "Build simulation, runtime and native host adapters" ON)
set(CMAKE_CXX_EXTENSIONS OFF)

function(af_target name)
    target_compile_features(${name} PUBLIC cxx_std_20)
    if(MSVC)
        target_compile_options(${name} PRIVATE /W4 /permissive- /utf-8 /fp:precise)
        if(AF_SANITIZE)
            target_compile_options(${name} PRIVATE /fsanitize=address /Zi)
            target_link_options(${name} PRIVATE /INCREMENTAL:NO /DEBUG)
        endif()
    else()
        target_compile_options(${name} PRIVATE -Wall -Wextra -Wpedantic -Wshadow)
        if(AF_SANITIZE)
            target_compile_options(${name} PRIVATE -fsanitize=address,undefined -fno-omit-frame-pointer)
            target_link_options(${name} PRIVATE -fsanitize=address,undefined)
        endif()
    endif()
endfunction()

function(af_library name path)
    add_library(af_${name} STATIC ${ARGN})
    af_target(af_${name})
    target_include_directories(af_${name} PUBLIC ${path}/include)
endfunction()

add_library(af_math INTERFACE)
target_include_directories(af_math INTERFACE core/math/include)
target_compile_features(af_math INTERFACE cxx_std_20)

af_library(model core/model core/model/src/model.cpp core/model/src/body.cpp core/model/src/physics.cpp)
target_link_libraries(af_model PUBLIC af_math)

function(af_app name dir dependency)
    add_executable(${name} apps/${dir}/main.cpp)
    af_target(${name})
    target_link_libraries(${name} PRIVATE ${dependency})
endfunction()

function(af_test name)
    if(BUILD_TESTING)
        add_executable(af_${name}_tests tests/${name}.cpp)
        af_target(af_${name}_tests)
        target_link_libraries(af_${name}_tests PRIVATE ${ARGN})
        add_test(NAME ${name} COMMAND af_${name}_tests)
    endif()
endfunction()

if(AF_BUILD_AUTHORING)
    af_library(kinematics core/kinematics core/kinematics/src/ik.cpp)
    target_link_libraries(af_kinematics PUBLIC af_model af_math)

    af_library(planning core/planning core/planning/src/profile.cpp core/planning/src/motion.cpp
        core/planning/src/jump.cpp)
    target_link_libraries(af_planning PUBLIC af_model PRIVATE af_kinematics af_math)

    af_library(authoring application/authoring application/authoring/src/take.cpp)
    target_link_libraries(af_authoring PUBLIC af_model PRIVATE af_planning)

    af_library(worker adapters/worker adapters/worker/src/worker.cpp)
    target_link_libraries(af_worker PUBLIC af_model PRIVATE af_planning)

    af_app(actionfigure cli af_worker)
    af_app(actionfigure-worker worker af_worker)
    af_test(jump af_planning af_kinematics)
    af_test(profile af_planning af_kinematics)
    af_test(motion af_planning af_kinematics)
    af_test(body_model af_model af_planning)
    af_test(authoring af_authoring)
    af_test(worker af_worker)
endif()

if(AF_BUILD_RUNTIME)
    af_library(simulation core/simulation core/simulation/src/arm.cpp
        core/simulation/src/dynamics.cpp core/simulation/src/constraints.cpp)
    target_link_libraries(af_simulation PUBLIC af_model)

    af_library(runtime application/runtime application/runtime/src/runtime.cpp
        application/runtime/src/body_session.cpp)
    target_link_libraries(af_runtime PUBLIC af_model PRIVATE af_simulation)

    af_app(actionfigure-arm arm af_runtime)
    af_test(runtime af_runtime af_simulation)
    add_subdirectory(adapters/runtime)
endif()

if(AF_BUILD_AUTHORING AND AF_BUILD_RUNTIME)
    af_test(physics af_runtime af_planning af_simulation)
endif()
