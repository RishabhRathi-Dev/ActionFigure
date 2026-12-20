# A usage message printed on an error path must not count as successful help.
execute_process(COMMAND "${PROGRAM}" --help TIMEOUT 10
    RESULT_VARIABLE status OUTPUT_VARIABLE help ERROR_VARIABLE errors)
if(NOT status STREQUAL "0" OR NOT errors STREQUAL ""
        OR NOT help MATCHES "^Usage: ${NAME}" OR NOT help MATCHES "Example.*[.]/${NAME}")
    message(FATAL_ERROR "${NAME} --help failed (${status})\n${errors}\n${help}")
endif()

# The worker's normal stdin/stdout stream must stay free of introductory text.
if(NAME STREQUAL "actionfigure-worker")
    execute_process(COMMAND "${CMAKE_COMMAND}" -E echo "AF1 1 human act --phase 0.25"
        COMMAND "${PROGRAM}" TIMEOUT 10 OUTPUT_STRIP_TRAILING_WHITESPACE
        RESULT_VARIABLE status OUTPUT_VARIABLE reply ERROR_VARIABLE errors)
    if(NOT status STREQUAL "0" OR NOT errors STREQUAL ""
            OR NOT reply MATCHES "^AF1 1 BEGIN 1\nframe,.*AF1 1 END$")
        message(FATAL_ERROR "Unexpected worker reply (${status})\n${errors}\n${reply}")
    endif()
endif()
