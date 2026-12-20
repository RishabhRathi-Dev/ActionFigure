#include <af/worker.hpp>

#include <exception>
#include <iostream>
#include <string_view>

int main(int argc, char** argv) try {
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);
    if (argc == 2 && std::string_view(argv[1]) == "--help") {
        std::cout <<
            "Usage: actionfigure-worker\n"
            "Reads one request per line from stdin until EOF. Start each line with\n"
            "AF1 <revision> followed by the arguments from ./actionfigure --help.\n"
            "Use increasing positive revision numbers. Replies wrap joint CSV in\n"
            "BEGIN and END records. Discard the request's output on ERROR.\n"
            "Example for PowerShell or Bash\n"
            "  echo 'AF1 1 human act --phase 0.25' | ./actionfigure-worker\n";
        return std::cout.flush() ? 0 : 1;
    }
    return af::worker::serve(std::cin, std::cout) ? 0 : 1;
} catch (const std::exception& error) {
    std::cerr << "Worker failed: " << error.what() << '\n';
    return 1;
}
