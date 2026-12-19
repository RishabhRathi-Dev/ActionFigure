if(NOT WIN32)
    set_property(TARGET af_simulation af_runtime af_model PROPERTY POSITION_INDEPENDENT_CODE ON)
endif()

add_library(actionfigure_runtime SHARED src/host.cpp)
af_target(actionfigure_runtime)
target_include_directories(actionfigure_runtime PUBLIC include)
target_compile_definitions(actionfigure_runtime PRIVATE AF_RUNTIME_EXPORTS)
target_link_libraries(actionfigure_runtime PRIVATE af_runtime)

if(BUILD_TESTING)
    add_executable(af_host_tests "${PROJECT_SOURCE_DIR}/tests/host.cpp")
    af_target(af_host_tests)
    target_link_libraries(af_host_tests PRIVATE actionfigure_runtime)
    add_test(NAME host_native COMMAND af_host_tests)

    # A genuine P/Invoke call through the DLL. No host game SDK is required.
    if(WIN32 AND NOT CMAKE_CROSSCOMPILING)
        find_program(AF_CSC csc.exe HINTS
            "$ENV{WINDIR}/Microsoft.NET/Framework64/v4.0.30319"
            "$ENV{WINDIR}/Microsoft.NET/Framework/v4.0.30319")
        if(AF_CSC)
            set(dir "${CMAKE_CURRENT_BINARY_DIR}/$<CONFIG>")
            set_target_properties(actionfigure_runtime af_host_tests PROPERTIES
                RUNTIME_OUTPUT_DIRECTORY "${dir}")
            set(source "${PROJECT_SOURCE_DIR}/tests/interop/Probe.cs")
            set(probe "${dir}/af_managed_probe.exe")
            if(CMAKE_SIZEOF_VOID_P EQUAL 4)
                set(platform x86)
            else()
                set(platform anycpu)
            endif()
            add_custom_command(OUTPUT "${probe}"
                COMMAND "${CMAKE_COMMAND}" -E make_directory "${dir}"
                # Keep MSBuild's native library search paths out of csc.exe.
                COMMAND "${CMAKE_COMMAND}" -E env --unset=LIB "${AF_CSC}" /nologo
                    /warnaserror+ /target:exe "/platform:${platform}"
                    "/out:$<SHELL_PATH:${probe}>" "$<SHELL_PATH:${source}>"
                DEPENDS "${source}" VERBATIM)
            add_custom_target(af_managed_probe ALL DEPENDS "${probe}")
            add_dependencies(af_managed_probe actionfigure_runtime)
            add_test(NAME host_managed COMMAND "${probe}")
        endif()
    endif()
endif()
